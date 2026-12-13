export class ContentProviderError extends Error {
  constructor(readonly code:
    | 'admin-required'
    | 'invalid-input'
    | 'invalid-metadata'
    | 'provider-unavailable'
    | 'candidate-unavailable'
    | 'file-selection-required'
    | 'source-already-approved'
    | 'capacity-exceeded') {
    // Never let raw boundary input or parser diagnostics enter logs.
    super(code);
    this.name = 'ContentProviderError';
  }
}
