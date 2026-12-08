# Bundled browser runtimes

These files are packaged with the desktop application so the Home, Activation,
PDF/JPG, and Assembly_File interfaces do not depend on third-party CDNs at
runtime. Update them only as an intentional release and repeat the offline UI
regression tests.

| File | Pinned version / source | SHA-256 |
|---|---|---|
| `tailwindcss-browser.js` | Tailwind browser CDN 3.4.17 | `176E894661AA9CDC9A5CBA6C720044CBBF7B8BD80D1C9A142A7C24B1B6C50D15` |
| `react-18.2.0.production.min.js` | React 18.2.0 UMD | `4B4969FA4EF3594324DA2C6D78CE8766FBBC2FD121FFF395AEDF997DB0A99A06` |
| `react-dom-18.2.0.production.min.js` | ReactDOM 18.2.0 UMD | `21758ED084CD0E37E735722EE4F3957EA960628A29DFA6C3CE1A1D47A2D6E4F7` |
| `babel-standalone.min.js` | Babel standalone 8.0.4 | `9A4B639C5C1E174EC4702ED5BA6CC897DD8DCBBB6FAF59C3A4B817A896C8AE2F` |
| `pdf-3.11.174.min.js` | PDF.js 3.11.174 | `5B5799E6F8C680663207AC5B42EE14EED2A406FA7AF48F50C154F0C0B1566946` |
| `pdf-3.11.174.worker.min.js` | PDF.js worker 3.11.174 | `FEABDF309770ED24BBA31A5467836CDC8CF639C705AF27D52B585B041BB8527B` |
| `three-0.158.0.min.js` | Three.js 0.158.0 | `3B3A1C97DE3CE65EC5B28C28D9F2805A738E9651622691BA771AA95C79D41D51` |

Google Fonts are intentionally not loaded. The desktop UI uses the installed
system font stack (`Inter`, `Sarabun`, `Segoe UI`, sans-serif) and therefore
remains readable without network access.
