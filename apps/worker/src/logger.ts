export type LogFields = Record<string, unknown>;
export type Logger = (message: string, fields?: LogFields) => void;

/** One JSON object per line. Never pass secrets in `fields`. */
export const jsonLogger: Logger = (message, fields = {}) => {
  console.log(
    JSON.stringify({ level: 'info', time: new Date().toISOString(), msg: message, ...fields }),
  );
};
