import type { ReactElement, SVGProps } from "react";
import { glyphPath, PIXEL_GLYPHS, PIXEL_GRID, type PixelGlyphName } from "./pixelGlyphs";

export type PixelIconProps = Omit<SVGProps<SVGSVGElement>, "ref" | "children"> & { size?: number | string };
export type PixelIconComponent = (props: PixelIconProps) => ReactElement;

function createPixelIcon(name: PixelGlyphName): PixelIconComponent {
  const path = glyphPath(PIXEL_GLYPHS[name]);
  function PixelIcon({ size = PIXEL_GRID * 2, className, ...props }: PixelIconProps) {
    return (
      <svg
        viewBox={`0 0 ${PIXEL_GRID} ${PIXEL_GRID}`}
        width={size}
        height={size}
        fill="currentColor"
        shapeRendering="crispEdges"
        focusable="false"
        {...props}
        className={className ? `nd-px ${className}` : "nd-px"}
        data-glyph={name}
      >
        <path d={path} />
      </svg>
    );
  }
  PixelIcon.displayName = `Px.${name}`;
  return PixelIcon;
}

/**
 * 客户端唯一的图标来源：`<Px.check aria-hidden />` 或作为 `leadingIcon={Px.check}` 传入控件。
 * The only icon source in the client, drawn from the shared 7×7 pixel glyphs.
 */
export const Px = Object.fromEntries(
  (Object.keys(PIXEL_GLYPHS) as PixelGlyphName[]).map((name) => [name, createPixelIcon(name)])
) as Record<PixelGlyphName, PixelIconComponent>;
