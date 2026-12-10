-- RLS performance bench (M65) — ข้อมูลสมมติจำนวนใกล้ cloud (10 ธ.ค. 2026: ลูกค้า 2,632 · สัญญา 2,687 · สถานี 8,990)
-- ใช้กับ DB ในเครื่องเท่านั้น: psql -f bench.sql  (ทำใน transaction แล้ว ROLLBACK — ไม่ทิ้งข้อมูล)
-- วัดในบทบาท authenticated (host / admin ส่วนกลาง) ด้วย EXPLAIN ANALYZE · ข้อมูลทั้งหมดเป็นข้อมูลสมมติ
\timing off
BEGIN;
SET LOCAL session_replication_role = replica;   -- ข้าม trigger ตอนเติมข้อมูลสมมติ (bench เท่านั้น)

INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
  ('00000000-0000-0000-0000-00000000be01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bench_host@test.local'),
  ('00000000-0000-0000-0000-00000000be02', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bench_admin@test.local');
INSERT INTO profiles (user_id, display_name, username, role, division_scope) VALUES
  ('00000000-0000-0000-0000-00000000be01', 'bench host', 'bench_host', 'host', '{central,province}'),
  ('00000000-0000-0000-0000-00000000be02', 'bench admin', 'bench_admin', 'admin', '{central}');

CREATE TEMP TABLE _b AS SELECT array_agg(id ORDER BY name) AS ids FROM branches;
INSERT INTO customers (id, branch_id, name)
SELECT gen_random_uuid(), (SELECT ids[1 + (g % array_length(ids, 1))] FROM _b),
       CASE WHEN g % 3 = 0 THEN 'บริษัท สมมติ ' ELSE 'ลูกค้า สมมติ ' END || g
  FROM generate_series(1, 2700) g;
INSERT INTO customer_phones (customer_id, phone, label)
SELECT id, '08' || lpad((row_number() OVER ())::text, 8, '0'), 'สมมติ' FROM customers WHERE name LIKE '%สมมติ %';
INSERT INTO contracts (id, customer_id, contract_no, start_date, term_months, value_total, status)
SELECT gen_random_uuid(), c.id, 'BENCH-' || row_number() OVER (), '2026-01-15', 12, 30000, 'active'
  FROM customers c WHERE c.name LIKE '%สมมติ %';
INSERT INTO contract_teams (contract_id, team_id)
SELECT c.id, (SELECT id FROM teams WHERE code = 'A') FROM contracts c WHERE c.contract_no LIKE 'BENCH-%';
INSERT INTO stations (contract_id, type, station_no, status)
SELECT c.id, 'IG', n, 'active' FROM contracts c, generate_series(1, 3) n WHERE c.contract_no LIKE 'BENCH-%';
INSERT INTO visits (id, contract_id, visit_date, visit_type, start_time, end_time)
SELECT gen_random_uuid(), c.id, '2026-11-10', 'routine', '09:00', '10:00' FROM contracts c WHERE c.contract_no LIKE 'BENCH-%';
INSERT INTO station_checks (visit_id, station_id, checked)
SELECT v.id, s.id, true FROM visits v JOIN stations s ON s.contract_id = v.contract_id
 WHERE v.contract_id IN (SELECT id FROM contracts WHERE contract_no LIKE 'BENCH-%');
SET LOCAL session_replication_role = origin;
ANALYZE customers; ANALYZE contracts; ANALYZE stations; ANALYZE visits; ANALYZE station_checks; ANALYZE customer_phones; ANALYZE contract_teams;

SELECT (SELECT count(*) FROM customers) customers, (SELECT count(*) FROM contracts) contracts,
       (SELECT count(*) FROM stations) stations, (SELECT count(*) FROM station_checks) checks;

SET LOCAL ROLE authenticated;
\echo '==== HOST ===='
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000be01', true);
\echo '-- Q1 customers ilike'
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY ON) SELECT id FROM customers WHERE name ILIKE '%บริษัท%';
\echo '-- Q2 contracts list (PostgREST style)'
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY ON) SELECT * FROM contracts ORDER BY start_date DESC LIMIT 1000;
\echo '-- Q3 stations + checks'
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY ON) SELECT count(*) FROM station_checks sc JOIN stations s ON s.id = sc.station_id;
\echo '-- Q4 customer phones'
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY ON) SELECT count(*) FROM customer_phones;
\echo '==== ADMIN (central) ===='
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000be02', true);
\echo '-- Q1 customers ilike'
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY ON) SELECT id FROM customers WHERE name ILIKE '%บริษัท%';
\echo '-- Q2 contracts list'
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY ON) SELECT * FROM contracts ORDER BY start_date DESC LIMIT 1000;
\echo '-- Q3 stations + checks'
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY ON) SELECT count(*) FROM station_checks sc JOIN stations s ON s.id = sc.station_id;
\echo '-- Q5 admin update scope (customers, no-op)'
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY ON) UPDATE customers SET name = name WHERE name ILIKE '%บริษัท%';
ROLLBACK;
