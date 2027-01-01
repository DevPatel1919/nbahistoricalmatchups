/** The home page's lit arena: stands, two beams, and a neutral court. Original artwork, purely decorative. */
export default function ArenaBackdrop() {
  return (
    <svg className="arena__art" viewBox="0 0 1280 620" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <path d="M0 120Q640 230 1280 120V330H0Z" fill="#33204f" />
      <path d="M0 190Q640 290 1280 190V350H0Z" fill="#442c66" />
      <path d="M0 262Q640 345 1280 262V400H0Z" fill="#573a7c" />
      <path d="M250 0L60 620H560L340 0ZM1030 0L1220 620H720L940 0Z" fill="#fff3c4" opacity=".09" />
      <path d="M210 350H1070L1400 620H-120Z" fill="#b8652f" />
      <path d="M210 350H640V620H-120Z" fill="#c8743a" />
      <g fill="none" stroke="#ffe3bf" strokeWidth="5">
        <path d="M232 362H1048L1330 606H-50Z" />
        <path d="M640 362V606" />
        <ellipse cx="640" cy="468" rx="128" ry="42" />
        <path d="M170 416Q420 420 400 474Q370 548 20 545M1110 416Q860 420 880 474Q910 548 1260 545" />
      </g>
      <path d="M133 448H292L268 506H66Z" fill="var(--side-a)" stroke="#ffe3bf" strokeWidth="5" />
      <path d="M1147 448H988L1012 506H1214Z" fill="var(--side-b)" stroke="#ffe3bf" strokeWidth="5" />
    </svg>
  );
}
