import { useEffect, useState } from "react";
import { getApiBaseUrl } from "@/lib/api/client";
import { cn } from "@/lib/utils";

export function getInitials(name?: string | null): string {
  const parts = (name || "Scholar").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  return parts
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function resolveAvatarUrl(avatarUrl?: string | null): string | null {
  if (!avatarUrl) return null;
  const trimmed = avatarUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/uploads/") || trimmed.startsWith("/api/")) {
    const base = getApiBaseUrl();
    return base ? `${base}${trimmed}` : trimmed;
  }
  return trimmed;
}

export interface UserAvatarProps {
  avatarUrl?: string | null | undefined;
  name?: string | null | undefined;
  alt?: string | undefined;
  className?: string | undefined;
  fallbackClassName?: string | undefined;
}

export function UserAvatar({
  avatarUrl,
  name,
  alt,
  className,
  fallbackClassName,
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedSrc = resolveAvatarUrl(avatarUrl);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedSrc]);

  const initials = getInitials(name);
  const showImage = Boolean(resolvedSrc) && !imgFailed;

  return (
    <div
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-magic text-primary-foreground",
        className,
      )}
    >
      {showImage ? (
        <img
          src={resolvedSrc!}
          alt={alt || name || "User avatar"}
          className="h-full w-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span
          className={cn(
            "flex h-full w-full items-center justify-center font-bold select-none",
            fallbackClassName,
          )}
        >
          {initials}
        </span>
      )}
    </div>
  );
}
