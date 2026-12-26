import React from "react";

/** Original vector illustration. Static paths keep the diagram sharp on high-DPI displays. */
export function ModelLayers() {
  return (
    <svg
      className="model-layers"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 530 210"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="stream">
          <stop stopColor="#438aff" stopOpacity="0" />
          <stop offset=".53" stopColor="#4d87fb" stopOpacity=".84" />
          <stop offset="1" stopColor="#7a93fc" stopOpacity=".72" />
        </linearGradient>
        <linearGradient id="core" x1="0" y1=".1" x2=".84" y2=".82">
          <stop stopColor="#bcf7ff" />
          <stop offset=".23" stopColor="#59c2ff" />
          <stop offset=".52" stopColor="#3b8bff" />
          <stop offset=".86" stopColor="#2d55ed" />
          <stop offset="1" stopColor="#5f62ff" />
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="#1561cb" />
          <stop offset=".035" stopColor="#82caff" />
          <stop offset=".13" stopColor="#449aff" />
          <stop offset=".44" stopColor="#1356e4" />
          <stop offset=".535" stopColor="#4a95ff" />
          <stop offset=".6" stopColor="#234cce" />
          <stop offset=".93" stopColor="#2438ae" />
          <stop offset="1" stopColor="#7e8cff" />
        </linearGradient>
        <linearGradient id="prism" x2=".4" y2="1">
          <stop stopColor="#aab9ff" stopOpacity=".7" />
          <stop offset=".4" stopColor="#81dfff" stopOpacity=".7" />
          <stop offset=".78" stopColor="#48a6ff" stopOpacity=".56" />
          <stop offset="1" stopColor="#d6f4ff" stopOpacity=".98" />
        </linearGradient>
        <linearGradient id="glaze" x1="0" y1="0" x2="1" y2=".5">
          <stop stopColor="#fff" stopOpacity=".7" />
          <stop offset=".49" stopColor="#e3fcff" stopOpacity=".88" />
          <stop offset=".62" stopColor="#93adff" stopOpacity=".52" />
          <stop offset="1" stopColor="#c0bcff" stopOpacity=".9" />
        </linearGradient>
        <linearGradient id="shine" x2=".8" y2="1">
          <stop stopColor="white" />
          <stop offset=".65" stopColor="#d2f9ff" />
          <stop offset="1" stopColor="#a6dbff" />
        </linearGradient>
        <filter id="soft" x="-55%" y="-130%" width="210%" height="360%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="11" />
        </filter>
        <filter id="edge-blur" x="-10%" y="-50%" width="120%" height="200%">
          <feGaussianBlur stdDeviation="2.1" />
        </filter>
        <path
          id="face"
          d="M-91 0Q-91-5-81-10L-19-42Q-3-50 13-44L80-16Q100-8 85 1L20 39Q8 46-7 40L-80 9Q-91 5-91 0Z"
        />
        <path
          id="side"
          d="M-91 0Q-91 5-80 9L-7 40Q8 46 20 39L85 1Q90-2 90-6V4Q90 8 85 11L20 49Q8 56-7 50L-80 19Q-91 15-91 10Z"
        />
        <g id="wafer">
          <use href="#side" fill="url(#glaze)" stroke="#698fff" strokeOpacity=".56" />
          <use href="#face" fill="url(#prism)" stroke="#fff" strokeWidth="1.4" />
          <use href="#face" transform="translate(0 5)" stroke="white" strokeWidth=".7" opacity=".74" />
        </g>
      </defs>
      <g stroke="url(#stream)" strokeWidth=".75">
        {Array.from({ length: 17 }, (_, i) => (
          <path
            key={i}
            opacity={0.27 + i * 0.015}
            d={`M0 ${160 - i * 5} C112 ${170 - i * 2} 137 ${16 + i * 4} 256 ${93 + i * 3} S463 ${205 - i * 6} 564 ${12 + i * 5}`}
          />
        ))}
      </g>
      <g transform="translate(324 68) rotate(-6)">
        <use href="#face" y="91" fill="#2f57b9" opacity=".25" filter="url(#soft)" />
        <use href="#wafer" y="70" />
        <use href="#face" y="58" fill="#3055fa" opacity=".66" filter="url(#soft)" />
        <use href="#wafer" y="47" />
        <use href="#face" y="38" fill="#373ce1" opacity=".47" filter="url(#soft)" />
        <use href="#wafer" y="24" />
        <use href="#face" y="18" fill="#103dbe" opacity=".6" filter="url(#soft)" />
        <use href="#side" fill="url(#edge)" stroke="#1959da" strokeOpacity=".8" strokeWidth=".8" />
        <use href="#face" fill="url(#core)" stroke="url(#shine)" strokeWidth="1.6" />
        <use href="#face" transform="scale(.935)" stroke="#fff" strokeOpacity=".38" />
        <g transform="matrix(1.64 .70 -1.34 .76 -5 -33)">
          <path
            id="engraving"
            d="M5 5h31l-6 7H5zm0 10h22l-6 7H5zm0 10h13l-6 7H5z"
            fill="#102bce"
            transform="translate(0 2)"
            opacity=".48"
            filter="url(#edge-blur)"
          />
          <path
            d="M5 5h31l-6 7H5zm0 10h22l-6 7H5zm0 10h13l-6 7H5z"
            fill="url(#shine)"
            stroke="white"
            strokeWidth=".6"
          />
        </g>
      </g>
    </svg>
  );
}
