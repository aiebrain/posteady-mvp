import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#f4f0e6",
        ink: "#1b1914",
        moss: {
          50: "#eef6f1",
          100: "#d5eadf",
          700: "#0f6e56",
          800: "#0c5744",
          900: "#16352c",
          950: "#10241e",
        },
        clay: "#c4552a",
        gold: "#e2a317",
      },
      fontFamily: {
        sans: ["Pretendard", "Noto Sans KR", "Apple SD Gothic Neo", "sans-serif"],
        display: ["Fraunces", "Pretendard", "serif"],
      },
      boxShadow: {
        card: "0 16px 40px rgba(48, 36, 18, 0.08)",
      },
    },
  },
  plugins: [],
};

export default config;
