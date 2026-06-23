import { ZodError } from "zod";

export const errorMiddleware = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const fieldErrors = err.issues.reduce((accumulator, issue) => {
      const path = issue.path.join(".");
      if (path && !accumulator[path]) {
        accumulator[path] = issue.message;
      }
      return accumulator;
    }, {});

    return res.status(400).json({
      message: Object.values(fieldErrors)[0] || "Validation failed.",
      fieldErrors,
      details: err.issues
    });
  }

  const status = err.status || 500;
  res.status(status).json({
    message: err.message || "Unexpected server error.",
    fieldErrors: err.fieldErrors || null,
    details: err.details || null
  });
};
