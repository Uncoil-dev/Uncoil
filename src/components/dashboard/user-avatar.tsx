"use client";

import { useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

/** Whether to draw the picture: it exists and is not the address that already failed to load. */
export function shouldShowPicture(image: string | null | undefined, failedImage: string | null): image is string {
  return Boolean(image) && image !== failedImage;
}

/**
 * The person's profile picture, or their initial on yellow when they have none or it fails to load.
 * A failure is remembered per address, so uploading a new picture is tried again.
 */
export function UserAvatar({
  image,
  name,
  size,
  alt = "",
  className,
}: {
  image?: string | null;
  name: string;
  size: number;
  alt?: string;
  className?: string;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const box = { width: size, height: size };
  if (shouldShowPicture(image, failedImage)) {
    return (
      <Image src={image} alt={alt} {...box} unoptimized referrerPolicy="no-referrer" onError={() => setFailedImage(image)} className={cn("block shrink-0 object-cover", className)} />
    );
  }
  return (
    <span
      style={box}
      className={cn("flex shrink-0 items-center justify-center bg-[#f4d44d] font-semibold !text-[#090909]", className)}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
