export class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message = 'Taarifa ulizotuma si sahihi.') => new AppError(400, 'INVALID_INPUT', message);
export const notFound = () => new AppError(404, 'NOT_FOUND', 'Taarifa hii haijapatikana.');
