/** A Blob that claims a size without holding the bytes, for testing the ZIP size limits. */
export class SizedBlob extends Blob {
  private readonly claimed: number;

  constructor(claimed: number) {
    super([]);
    this.claimed = claimed;
  }

  override get size(): number {
    return this.claimed;
  }
}
