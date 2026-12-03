// Next's test font hook reads the exact Google stylesheet URL. Use only
// local fallback faces here; real development and production are unchanged.
const faces = (name, fallback) => [400, 700].map((weight) =>
  `@font-face { font-family: '${name}'; font-weight: ${weight}; src: local('${fallback}'); }`
).join("\n");

module.exports = {
  "https://fonts.googleapis.com/css2?family=PT+Sans:wght@400;700&display=swap": faces("PT Sans", "Arial"),
  "https://fonts.googleapis.com/css2?family=Source+Code+Pro:wght@400;700&display=swap": faces("Source Code Pro", "Courier New"),
};
