"""
RLS performance rewrite generator (M65) — อ่าน policy ปัจจุบัน (JSON จาก pg_policies) แล้วสร้าง SQL ที่
  1. รวม permissive policy ต่อ (ตาราง, คำสั่ง) ให้เหลือตัวเดียว: USING = OR ของทุกตัว · WITH CHECK = OR ของทุกตัว
     (กติกา Postgres: permissive หลายตัว = OR กันแยก USING / WITH CHECK · policy ที่ไม่มี WITH CHECK ใช้ USING แทน)
  2. ห่อฟังก์ชันที่ไม่ขึ้นกับแถวด้วย (SELECT ...) → initplan คำนวณครั้งเดียวต่อคำสั่ง:
     current_app_role() · is_host() · auth.uid() · current_setting(...)
  3. branch_in_scope(X) → COALESCE((X) = ANY ((SELECT scope_branch_ids())::uuid[]), false)  (ความหมายเท่าเดิม: X null/ไม่มี = false)
ความหมายสิทธิ์เท่าเดิมทุกตัว (OR ของชุดเดิม) — ยืนยันด้วย pgTAP 82 (เทียบนิพจน์เดิม/ใหม่ทีละ role × ตาราง × คำสั่ง)

ใช้:  python generate_policies.py policies.json migration_body.sql equivalence_cases.sql
"""
import json
import re
import sys

CMDS = ["SELECT", "INSERT", "UPDATE", "DELETE"]
WRAPPED = {
    "( SELECT is_host() AS is_host)": "\x00H\x00",
    "( SELECT current_app_role() AS current_app_role)": "\x00R\x00",
    "( SELECT auth.uid() AS uid)": "\x00U\x00",
}


def _balanced_arg(s, start):
    """s[start] == '(' → index after the matching ')'."""
    depth = 0
    for i in range(start, len(s)):
        if s[i] == "(":
            depth += 1
        elif s[i] == ")":
            depth -= 1
            if depth == 0:
                return i + 1
    raise ValueError("unbalanced: " + s)


def _replace_call(expr, name, fn):
    out, i = "", 0
    pat = re.compile(r"(?<![\w.])" + re.escape(name) + r"\(")
    while True:
        m = pat.search(expr, i)
        if not m:
            return out + expr[i:]
        open_idx = m.end() - 1
        close = _balanced_arg(expr, open_idx)
        out += expr[i:m.start()] + fn(expr[open_idx + 1:close - 1])
        i = close


def wrap(expr):
    if expr is None:
        return None
    for k, v in WRAPPED.items():
        expr = expr.replace(k, v)
    expr = re.sub(r"(?<![\w.])is_host\(\)", "( SELECT is_host() AS is_host)", expr)
    expr = re.sub(r"(?<![\w.])current_app_role\(\)", "( SELECT current_app_role() AS current_app_role)", expr)
    expr = re.sub(r"(?<![\w.])auth\.uid\(\)", "( SELECT auth.uid() AS uid)", expr)
    expr = _replace_call(expr, "current_setting",
                         lambda a: "( SELECT current_setting(" + a + ") AS current_setting)")
    expr = _replace_call(expr, "branch_in_scope",
                         lambda a: "COALESCE((" + a + ") = ANY ((( SELECT scope_branch_ids() AS scope_branch_ids))::uuid[]), false)")
    for k, v in WRAPPED.items():
        expr = expr.replace(v, k)
    return expr


def _or(terms):
    seen, uniq = set(), []
    for t in terms:
        if t is None:
            continue
        if t.strip() == "true":
            return "true"
        if t not in seen:
            seen.add(t)
            uniq.append(t)
    if not uniq:
        return None
    if len(uniq) == 1:
        return uniq[0]
    return " OR ".join("(" + t + ")" for t in uniq)


def combined(pols, cmd, kind, transform):
    """kind: 'using' | 'check' — OR ของ policy ที่ใช้กับคำสั่งนี้ (ตาม Postgres)."""
    terms = []
    for p in pols:
        if p["cmd"] not in (cmd, "ALL"):
            continue
        if kind == "using":
            if cmd in ("SELECT", "UPDATE", "DELETE"):
                terms.append(transform(p["q"]))
        else:
            if cmd in ("INSERT", "UPDATE"):
                terms.append(transform(p["c"] if p["c"] is not None else p["q"]))
    return _or(terms)


def main(src, out_sql, out_cases):
    pols = json.load(open(src, encoding="utf-8"))
    for p in pols:
        assert p["perm"] == "PERMISSIVE" and p["roles"] == ["authenticated"], p
    tables = sorted({p["t"] for p in pols})
    sql, cases = [], []
    for t in tables:
        tp = [p for p in pols if p["t"] == t]
        new = {}
        for cmd in CMDS:
            u = combined(tp, cmd, "using", wrap)
            c = combined(tp, cmd, "check", wrap)
            if u is None and c is None:
                continue
            new[cmd] = (u, c)
            # กรณีเทียบ (นิพจน์เดิมไม่ห่อ vs ใหม่)
            for kind, old_e, new_e in (("using", combined(tp, cmd, "using", lambda x: x), u),
                                       ("check", combined(tp, cmd, "check", lambda x: x), c)):
                if old_e is not None:
                    cases.append((t, cmd, kind, old_e, new_e))
        old_shape = sorted((p["cmd"], p["q"], p["c"]) for p in tp)
        new_shape = sorted((cmd, u if cmd != "INSERT" else None, c) for cmd, (u, c) in new.items())
        if old_shape == new_shape and all(p["cmd"] != "ALL" for p in tp):
            sql.append(f"-- {t}: ไม่เปลี่ยน (1 policy ต่อคำสั่ง · ห่อแล้ว)")
            continue
        sql.append(f"\n-- ---- {t} ----")
        for p in tp:
            sql.append(f'DROP POLICY "{p["n"]}" ON public.{t};')
        for cmd, (u, c) in new.items():
            name = f"{t}_{cmd.lower()}"
            stmt = f'CREATE POLICY "{name}" ON public.{t} FOR {cmd} TO authenticated'
            if cmd in ("SELECT", "UPDATE", "DELETE"):
                stmt += f"\n  USING ({u})"
            if cmd in ("INSERT", "UPDATE"):
                stmt += f"\n  WITH CHECK ({c})"
            sql.append(stmt + ";")
    open(out_sql, "w", encoding="utf-8").write("\n".join(sql) + "\n")
    lines = []
    for (t, cmd, kind, o, n) in cases:
        esc = lambda s: s.replace("$", "\\$")
        lines.append(f"('{t}','{cmd}','{kind}',$o${o}$o$,$n${n}$n$)")
    open(out_cases, "w", encoding="utf-8").write(",\n".join(lines) + "\n")
    print(f"tables={len(tables)} cases={len(cases)}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
