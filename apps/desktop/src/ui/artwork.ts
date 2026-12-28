/* 移植自 docs/prototypes/desktop-panel-a.html：设备插画（原创造型）和它们共用的渐变。
   都是写死的静态 SVG，不拼接任何外部数据。 */
export const DEFS = `  <defs>
    <radialGradient id="g-shadow"><stop offset="0" stop-color="#000" stop-opacity=".32"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    <linearGradient id="g-bezel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34353B"/><stop offset="1" stop-color="#16171B"/></linearGradient>
    <linearGradient id="g-lid-edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".45"/><stop offset="1" stop-color="#FFFFFF" stop-opacity=".04"/></linearGradient>
    <linearGradient id="g-alu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6F7F9"/><stop offset=".55" stop-color="#DADDE2"/><stop offset="1" stop-color="#B7BBC3"/></linearGradient>
    <linearGradient id="g-alu-front" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FAFBFC"/><stop offset=".6" stop-color="#DEE1E6"/><stop offset="1" stop-color="#C9CDD4"/></linearGradient>
    <linearGradient id="g-alu-top" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#E9EBEF"/><stop offset="1" stop-color="#FFFFFF"/></linearGradient>
    <linearGradient id="g-alu-side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#B4B8C0"/><stop offset="1" stop-color="#9599A2"/></linearGradient>
    <linearGradient id="g-scoop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A9ADB5"/><stop offset="1" stop-color="#D3D6DB"/></linearGradient>
    <linearGradient id="g-glare" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".26"/><stop offset=".55" stop-color="#FFFFFF" stop-opacity=".04"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
    <linearGradient id="g-wall-warm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C7D6EE"/><stop offset=".5" stop-color="#6F8BB3"/><stop offset="1" stop-color="#2C3F5E"/></linearGradient>
    <linearGradient id="g-wall-cool" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#BFE0DA"/><stop offset=".5" stop-color="#4F8F86"/><stop offset="1" stop-color="#1D3F3C"/></linearGradient>
    <linearGradient id="g-wall-teal" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#22344F"/><stop offset=".55" stop-color="#4D7487"/><stop offset="1" stop-color="#93D3C4"/></linearGradient>
    <linearGradient id="g-nas" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#454952"/><stop offset="1" stop-color="#23252B"/></linearGradient>
    <linearGradient id="g-folder-back" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4F7FD6"/><stop offset="1" stop-color="#2D64C8"/></linearGradient>
    <linearGradient id="g-folder-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9CBDF3"/><stop offset="1" stop-color="#6A97E6"/></linearGradient>
    <pattern id="p-lattice" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="6" cy="6" r="1" fill="#FFFFFF" fill-opacity=".3"/></pattern>
    <clipPath id="c-laptop"><rect x="45" y="15" width="150" height="96" rx="3.5"/></clipPath>
    <clipPath id="c-monitor"><rect x="31" y="13" width="178" height="104" rx="3"/></clipPath>
  </defs>
  <symbol id="art-folder" viewBox="0 0 24 20"><path d="M1 3.5A1.5 1.5 0 0 1 2.5 2h6l2 2h10A1.5 1.5 0 0 1 22 5.5v11A1.5 1.5 0 0 1 20.5 18h-18A1.5 1.5 0 0 1 1 16.5z" fill="url(#g-folder-back)"/><path d="M1 7.5A1.5 1.5 0 0 1 2.5 6h18A1.5 1.5 0 0 1 22 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-18A1.5 1.5 0 0 1 1 16.5z" fill="url(#g-folder-front)"/><path d="M2.5 6.6h18" stroke="#fff" stroke-opacity=".5" stroke-width=".8"/></symbol>`;

function laptopArt(id: string, wall: string): string {
  return `<symbol id="${id}" viewBox="0 0 240 160">
    <ellipse cx="120" cy="140" rx="104" ry="9" fill="url(#g-shadow)"/>
    <rect x="38" y="8" width="164" height="110" rx="9" fill="url(#g-bezel)"/>
    <rect x="38.5" y="8.5" width="163" height="109" rx="8.5" fill="none" stroke="url(#g-lid-edge)"/>
    <rect x="45" y="15" width="150" height="96" rx="3.5" fill="url(#${wall})"/>
    <g clip-path="url(#c-laptop)">
      <circle cx="70" cy="34" r="34" fill="#FFFFFF" opacity=".16"/>
      <circle cx="176" cy="104" r="40" fill="#000000" opacity=".12"/>
      <rect x="45" y="15" width="150" height="96" fill="url(#p-lattice)"/>
      <rect x="62" y="30" width="116" height="68" rx="4" fill="#FFFFFF" opacity=".95"/>
      <path d="M66 30H88V98H66a4 4 0 0 1-4-4V34a4 4 0 0 1 4-4z" fill="#EAF0F5"/>
      <rect x="66" y="35" width="8" height="8" rx="2" fill="#4D7487"/>
      <rect x="66" y="49" width="18" height="3" rx="1.5" fill="#4D7487" opacity=".55"/><rect x="66" y="56" width="15" height="3" rx="1.5" fill="#C3D3DD"/><rect x="66" y="63" width="17" height="3" rx="1.5" fill="#C3D3DD"/>
      <rect x="95" y="36" width="36" height="4" rx="2" fill="#C9CDD6"/>
      <rect x="95" y="45" width="76" height="20" rx="3" fill="#F1F5F8" stroke="#C3D3DD" stroke-width=".8" stroke-dasharray="2.5 2"/>
      <rect x="95" y="71" width="58" height="3" rx="1.5" fill="#E1E4EA"/><rect x="95" y="78" width="70" height="3" rx="1.5" fill="#E1E4EA"/><rect x="95" y="85" width="46" height="3" rx="1.5" fill="#E1E4EA"/>
    </g>
    <path d="M45 15H128L72 111H45Z" fill="url(#g-glare)"/>
    <path d="M12 118H228a3 3 0 0 1 3 3v1.5a8 8 0 0 1-8 8H17a8 8 0 0 1-8-8V121a3 3 0 0 1 3-3Z" fill="url(#g-alu)"/>
    <path d="M14 118.6H226" stroke="#FFFFFF" stroke-opacity=".9" stroke-width=".8"/>
    <rect x="100" y="118" width="40" height="4" rx="2" fill="url(#g-scoop)"/>
    <path d="M18 130H222" stroke="#000000" stroke-opacity=".14"/>
  </symbol>`;
}

export const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  ${laptopArt('art-laptop-pro', 'g-wall-warm')}
  ${laptopArt('art-laptop-air', 'g-wall-cool')}
  <symbol id="art-tower" viewBox="0 0 240 160">
    <ellipse cx="124" cy="146" rx="66" ry="8" fill="url(#g-shadow)"/>
    <path d="M158 24L174 13V131L158 143Z" fill="url(#g-alu-side)"/>
    <path d="M84 24L100 13H174L158 24Z" fill="url(#g-alu-top)"/>
    <rect x="78" y="22" width="82" height="122" rx="8" fill="url(#g-alu-front)"/>
    <rect x="78.5" y="22.5" width="81" height="121" rx="7.5" fill="none" stroke="#FFFFFF" stroke-opacity=".85"/>
    <rect x="78.5" y="22.5" width="81" height="121" rx="7.5" fill="none" stroke="#000000" stroke-opacity=".08"/>
    <g stroke="#1E2026" stroke-opacity=".16" stroke-width="1.5" stroke-linecap="round">
      <path d="M92 36H146M92 41H146M92 46H146M92 51H146M92 56H146M92 61H146M92 66H146M92 71H146"/>
    </g>
    <rect x="90" y="116" width="13" height="5" rx="2.5" fill="#2A2C33"/><rect x="108" y="116" width="13" height="5" rx="2.5" fill="#2A2C33"/>
    <circle cx="140" cy="118.5" r="3.4" fill="#2A2C33"/><circle cx="140" cy="118.5" r="1.4" fill="#4A4D55"/>
    <circle cx="119" cy="96" r="7" fill="#35E07A" opacity=".18"/><circle cx="119" cy="96" r="2.3" fill="#35E07A"/>
    <path d="M160 26L172 18" stroke="#FFFFFF" stroke-opacity=".6"/>
  </symbol>
  <symbol id="art-monitor" viewBox="0 0 240 160">
    <ellipse cx="120" cy="148" rx="62" ry="7" fill="url(#g-shadow)"/>
    <path d="M107 118h26l6 26h-38z" fill="url(#g-alu-side)"/>
    <rect x="82" y="141" width="76" height="7" rx="3.5" fill="url(#g-alu)"/>
    <rect x="26" y="8" width="188" height="116" rx="7" fill="url(#g-bezel)"/>
    <rect x="26.5" y="8.5" width="187" height="115" rx="6.5" fill="none" stroke="url(#g-lid-edge)"/>
    <rect x="31" y="13" width="178" height="104" rx="3" fill="url(#g-wall-teal)"/>
    <g clip-path="url(#c-monitor)">
      <path d="M31 92C70 70 120 100 209 64V117H31Z" fill="#FFFFFF" opacity=".12"/>
      <path d="M31 104C90 86 140 110 209 88V117H31Z" fill="#FFFFFF" opacity=".1"/>
      <rect x="50" y="28" width="86" height="58" rx="4" fill="#FFFFFF" opacity=".94"/>
      <rect x="50" y="28" width="86" height="9" rx="4" fill="#EEF2F8"/>
      <rect x="124" y="31" width="8" height="3" rx="1.5" fill="#C5CBD6"/>
      <rect x="57" y="45" width="40" height="3" rx="1.5" fill="#C5CBD6"/><rect x="57" y="52" width="68" height="3" rx="1.5" fill="#E2E6EE"/><rect x="57" y="59" width="56" height="3" rx="1.5" fill="#E2E6EE"/><rect x="57" y="68" width="30" height="10" rx="3" fill="#3D7BE8"/>
      <rect x="120" y="50" width="76" height="48" rx="4" fill="#FFFFFF" opacity=".7"/>
      <rect x="31" y="108" width="178" height="9" fill="#FFFFFF" opacity=".55"/>
      <rect x="104" y="110" width="5" height="5" rx="1.2" fill="#3D7BE8"/><rect x="112" y="110" width="5" height="5" rx="1.2" fill="#5A6475"/><rect x="120" y="110" width="5" height="5" rx="1.2" fill="#E4A93A"/><rect x="128" y="110" width="5" height="5" rx="1.2" fill="#5A6475"/>
    </g>
    <path d="M31 13H118L60 117H31Z" fill="url(#g-glare)"/>
  </symbol>
  <symbol id="art-appicon" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="g-app" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#93D3C4"/><stop offset=".55" stop-color="#4D7487"/><stop offset="1" stop-color="#2C3F5E"/></linearGradient>
      <radialGradient id="g-app-glow" cx=".3" cy=".2" r=".8"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".45"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
    </defs>
    <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#g-app)"/>
    <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#g-app-glow)"/>
    <rect x="2.5" y="2.5" width="59" height="59" rx="13.5" fill="none" stroke="#FFFFFF" stroke-opacity=".28"/>
    <g stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" opacity=".9">
      <path d="M32 15L48 32L32 49L16 32Z" fill="none" stroke-opacity=".55"/>
      <path d="M16 32H48M32 15V49" stroke-opacity=".35"/>
    </g>
    <circle cx="32" cy="32" r="6" fill="#FFFFFF"/>
    <circle cx="32" cy="15" r="3.6" fill="#FFFFFF"/><circle cx="48" cy="32" r="3.6" fill="#C9EDE4"/><circle cx="32" cy="49" r="3.6" fill="#FFFFFF"/><circle cx="16" cy="32" r="3.6" fill="#FFFFFF" fill-opacity=".7"/>
  </symbol>
  <symbol id="art-nas" viewBox="0 0 240 160">
    <ellipse cx="124" cy="146" rx="74" ry="8" fill="url(#g-shadow)"/>
    <path d="M170 30L184 20V128L170 140Z" fill="#1B1D22"/>
    <path d="M68 30L82 20H184L170 30Z" fill="#555A64"/>
    <rect x="62" y="30" width="108" height="110" rx="9" fill="url(#g-nas)"/>
    <rect x="62.5" y="30.5" width="107" height="109" rx="8.5" fill="none" stroke="#FFFFFF" stroke-opacity=".1"/>
    <g>
      <rect x="72" y="42" width="20" height="78" rx="3" fill="#2A2D34" stroke="#FFFFFF" stroke-opacity=".06"/>
      <rect x="96" y="42" width="20" height="78" rx="3" fill="#2A2D34" stroke="#FFFFFF" stroke-opacity=".06"/>
      <rect x="120" y="42" width="20" height="78" rx="3" fill="#2A2D34" stroke="#FFFFFF" stroke-opacity=".06"/>
      <rect x="144" y="42" width="20" height="78" rx="3" fill="#2A2D34" stroke="#FFFFFF" stroke-opacity=".06"/>
      <path d="M77 50h10M77 54h10M101 50h10M101 54h10M125 50h10M125 54h10M149 50h10M149 54h10" stroke="#FFFFFF" stroke-opacity=".14" stroke-linecap="round"/>
      <circle cx="82" cy="112" r="2" fill="#6B707A"/><circle cx="106" cy="112" r="2" fill="#6B707A"/><circle cx="130" cy="112" r="2" fill="#6B707A"/><circle cx="154" cy="112" r="2" fill="#6B707A"/>
    </g>
    <circle cx="116" cy="130" r="3.2" fill="none" stroke="#7A7F8A" stroke-width="1.2"/>
    <path d="M70 31.5H162" stroke="#FFFFFF" stroke-opacity=".22"/>
  </symbol>
</svg>`;
