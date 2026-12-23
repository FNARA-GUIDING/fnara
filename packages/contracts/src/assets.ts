/** Pictures. A video is not uploaded: people paste a YouTube address. */

export type PictureType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'image/avif' | 'image/svg+xml';

/** Asks for a place to upload to. */
export interface NewPicture {
  type: PictureType;
  /** Bytes. */
  size: number;
}

export interface PictureUpload {
  id: string;
  /** `PUT` the file here, with its type as `Content-Type`. Then ask the API to check it. */
  uploadUrl: string;
}

/** A picture that was checked. Its type can differ from the file that was uploaded. */
export interface Picture {
  id: string;
  /** Use this address, or one from `variants`, as it is: a picture whose address is in no draft or version is removed. */
  url: string;
  type: PictureType;
  size: number;
  /** Null for an SVG that does not say. */
  width: number | null;
  height: number | null;
  /** Smaller copies, narrowest first. None for SVG and animations. */
  variants: PictureVariant[];
}

export interface PictureVariant {
  width: number;
  url: string;
}
