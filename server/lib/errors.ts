export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code = 'APPLICATION_ERROR'
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}
