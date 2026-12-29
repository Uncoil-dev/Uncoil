"use client";

import { useState } from "react";
import Image from "next/image";
import { PixelFace } from "@/components/dashboard/pixel-face";
import { cn } from "@/lib/utils";

/** Whether to draw the picture: it exists and is not the address that already failed to load. */
export function shouldShowPicture(image: string | null | undefined, failedImage: string | null): image is string {
  return Boolean(image) && image !== failedImage;
}

/**
 * The one picture of a person, used wherever someone is shown: their photo, or a pixel face when they have none or it
 * fails to load. The face comes from the account id, so it survives a new name and differs for people who share one.
 * A failure is remembered per address, so uploading a new picture is tried again.
 */
export function UserAvatar({
  id,
  image,
  name,
  size,
  alt = "",
  className,
}: {
  id?: string | null;
  image?: string | null;
  /** Draws the face when there is no account to draw it from, such as in the demo. */
  name: string;
  size: number;
  alt?: string;
  className?: string;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  if (shouldShowPicture(image, failedImage)) {
    return (
      <Image src={image} alt={alt} width={size} height={size} unoptimized referrerPolicy="no-referrer" style={{ width: size, height: size }} onError={() => setFailedImage(image)} className={cn("block shrink-0 object-cover", className)} />
    );
  }
  return <PixelFace seed={id || name} size={size} label={alt || undefined} className={className} />;
}
