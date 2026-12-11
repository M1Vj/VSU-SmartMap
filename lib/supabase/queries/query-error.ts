/** Plain error fields returned by SmartMap query helpers; no SDK prototype. */
export type QueryError = {
  name: string;
  message: string;
  details: string;
  hint: string;
  code: string;
};
