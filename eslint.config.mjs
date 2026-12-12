import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

const eslintConfig = [
  ...nextCoreWebVitals,
  { ignores: ["public/visca-play/game.js", "visca/campus-3d-command/vendor/three/**"] },
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "output/**",
      ".playwright-cli/**",
    ],
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/purity": "off",
    },
  },
];

export default eslintConfig;
