export class AppError extends Error {
    status;
    code;
    constructor(status, message, code = 'APPLICATION_ERROR') {
        super(message);
        this.status = status;
        this.code = code;
        this.name = 'AppError';
    }
}
export class ConfigurationError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ConfigurationError';
    }
}
