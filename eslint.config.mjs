import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [".next/**", "public/sw.js", "node_modules/**"],
  },
  // ห้ามใช้ input วันที่/เวลาของเบราว์เซอร์ตรงๆ — รูปแบบแสดงตามภาษาเครื่อง (en-US = mm/dd/yyyy) ทำให้กรอกวันที่ผิดเงียบๆ
  {
    files: ["**/*.{ts,tsx,jsx}"],
    ignores: ["components/ui/DateInput.tsx"], // DateInput ใช้ type="date" ซ่อนไว้เปิดปฏิทินเท่านั้น
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='type'][value.value=/^(date|datetime-local|month|time)$/]",
          message: "ใช้ <DateInput> แทน — input ของเบราว์เซอร์แสดงตามภาษาเครื่อง",
        },
      ],
    },
  },
];

export default eslintConfig;
