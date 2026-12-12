export interface AttachmentPolicy {
  shouldUploadScreenshot(testFailed: boolean): boolean;
  shouldUploadVideo(testFailed: boolean): boolean;
  shouldUploadTrace(testFailed: boolean): boolean;
}

/**
 * Mirrors the capture policy set in playwright.config.ts (screenshot:
 * only-on-failure, video: retain-on-failure) so reporting upload decisions
 * stay consistent with what Playwright actually captures. Trace capture is
 * left to the user's own config value (see the TODO there); when a trace
 * attachment exists we forward it regardless of outcome.
 */
export const defaultAttachmentPolicy: AttachmentPolicy = {
  shouldUploadScreenshot: (testFailed) => testFailed,
  shouldUploadVideo: (testFailed) => testFailed,
  shouldUploadTrace: () => true,
};
