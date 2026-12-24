import * as React from "react";
import { cn } from "../lib/cn";
import { CourseIcon } from "./course-icon";

/**
 * Soft tint pairs for dishes without a photo. Literal class names so Tailwind
 * keeps them. The tint is picked from the course name, so every dish in a
 * course shares a colour and the menu reads as grouped even with no photos.
 */
const TINTS = [
  { bg: "bg-emerald-50", fg: "text-emerald-600/70", ring: "ring-emerald-100" },
  { bg: "bg-amber-50", fg: "text-amber-600/70", ring: "ring-amber-100" },
  { bg: "bg-rose-50", fg: "text-rose-500/70", ring: "ring-rose-100" },
  { bg: "bg-sky-50", fg: "text-sky-600/70", ring: "ring-sky-100" },
  { bg: "bg-violet-50", fg: "text-violet-500/70", ring: "ring-violet-100" },
  { bg: "bg-orange-50", fg: "text-orange-600/70", ring: "ring-orange-100" },
] as const;

function tintFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return TINTS[h % TINTS.length];
}

export interface ItemThumbProps {
  /** Photo URL. Falls back to the course icon when empty or when it fails to load. */
  src?: string | null;
  /** Lucide icon name stored on the course. */
  courseIcon?: string | null;
  /** Course name: picks the tint and guesses the icon when none is stored. */
  courseName?: string;
  /** Used for the image's alt text only when the photo is the sole content. */
  alt?: string;
  /** Size of the icon in the placeholder. */
  iconClassName?: string;
  /**
   * Dish name. When given, the placeholder shows its first letter large, with
   * the course icon small in the corner, so dishes of one course still differ.
   */
  label?: string;
  className?: string;
  imgClassName?: string;
}

/**
 * A dish picture: the photo when there is one, otherwise a quiet tinted tile
 * with the course icon. Fills its parent; give the parent the size/aspect.
 */
export function ItemThumb({
  src,
  courseIcon,
  courseName,
  alt = "",
  iconClassName,
  label,
  className,
  imgClassName,
}: ItemThumbProps) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [src]);
  const tint = tintFor(courseName || "");

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
        className={cn("h-full w-full object-cover", imgClassName, className)}
      />
    );
  }
  const initial = label?.trim().charAt(0).toUpperCase();
  if (initial) {
    return (
      <div
        className={cn("relative flex h-full w-full items-center justify-center bg-gradient-to-br from-white/0 to-black/[0.03]", tint.bg, tint.fg, className)}
        aria-hidden="true"
      >
        <span className="select-none text-4xl font-semibold leading-none opacity-80">{initial}</span>
        <CourseIcon
          name={courseIcon}
          courseName={courseName}
          className={cn("absolute bottom-2 start-2 h-4 w-4 stroke-[1.75] opacity-70", iconClassName)}
        />
      </div>
    );
  }
  return (
    <div
      className={cn("flex h-full w-full items-center justify-center", tint.bg, tint.fg, className)}
      aria-hidden="true"
    >
      <CourseIcon
        name={courseIcon}
        courseName={courseName}
        className={cn("h-8 w-8 stroke-[1.5]", iconClassName)}
      />
    </div>
  );
}
