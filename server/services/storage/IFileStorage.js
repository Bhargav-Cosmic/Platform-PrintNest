/**
 * @interface IFileStorage
 * Common file storage interface for uploading, downloading, deleting, and accessing private files.
 */
export class IFileStorage {
  getUploadPath(fileName) { throw new Error('Not implemented'); }
  promoteUpload(fileName) { throw new Error('Not implemented'); }
  quarantineUpload(fileName) { throw new Error('Not implemented'); }
  resolveForRead(key, legacyName) { throw new Error('Not implemented'); }
  deleteObject(key, legacyName) { throw new Error('Not implemented'); }
  checksumFile(filePath) { throw new Error('Not implemented'); }
  reapTemporaryFiles(options) { throw new Error('Not implemented'); }
  createSignedDownloadUrl(storageKey, expiresInSeconds) { throw new Error('Not implemented'); }
  uploadBuffer(storageKey, buffer, contentType) { throw new Error('Not implemented'); }
}
