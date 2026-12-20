"use strict";

class ServiceError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

module.exports = { ServiceError };
