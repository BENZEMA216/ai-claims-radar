import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "#FAF8F4",
        panel: "#FFFFFF",
        hover: "#F3F0E9",
        band: "#EFECE4",
        hairline: "#E5E0D6",
        hairlineSubtle: "#EFECE4",
        hairlineStrong: "#C8C1B4",
        ink: "#141311",
        inkMuted: "#686259",
        inkDim: "#918A7E",
        verdict: {
          confirmed: "#047857",
          confirmedBg: "#ECFDF5",
          confirmedBorder: "#A7F3D0",
          partial: "#B45309",
          partialBg: "#FFFBEB",
          partialBorder: "#FDE68A",
          refuted: "#BE123C",
          refutedBg: "#FFF1F2",
          refutedBorder: "#FECDD3",
          contested: "#6D28D9",
          contestedBg: "#F5F3FF",
          contestedBorder: "#DDD6FE",
          pending: "#475569",
          pendingBg: "#F1F5F9",
          pendingBorder: "#CBD5E1",
        },
      },
      fontFamily: {
        sans: [
          '"Inter"',
          "-apple-system",
          "BlinkMacSystemFont",
          '"PingFang SC"',
          '"Noto Sans SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          "sans-serif",
        ],
        mono: [
          '"IBM Plex Mono"',
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
      },
      boxShadow: {
        paper: "0 1px 3px rgba(20, 18, 14, 0.05)",
        squircle: "0 1px 3px rgba(20, 18, 14, 0.11)",
        drawer: "-8px 0 32px rgba(20, 18, 14, 0.10)",
      },
    },
  },
  plugins: [],
};

export default config;
