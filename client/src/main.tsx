import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import "@fontsource-variable/inter";
import "@fontsource/hind/400.css";
import "@fontsource/hind/500.css";
import "@fontsource/hind/600.css";
import "@fontsource/geist-mono/400.css";
// Scripts the UI languages need. Each @font-face carries a unicode-range, so a browser only
// downloads the file for the script actually on screen; Devanagari (Hindi, Marathi) is Hind.
import "@fontsource/noto-sans-bengali/400.css";
import "@fontsource/noto-sans-bengali/500.css";
import "@fontsource/noto-sans-bengali/600.css";
import "@fontsource/noto-sans-tamil/400.css";
import "@fontsource/noto-sans-tamil/500.css";
import "@fontsource/noto-sans-tamil/600.css";
import "@fontsource/noto-sans-telugu/400.css";
import "@fontsource/noto-sans-telugu/500.css";
import "@fontsource/noto-sans-telugu/600.css";
import "@fontsource/noto-sans-arabic/400.css";
import "@fontsource/noto-sans-arabic/500.css";
import "@fontsource/noto-sans-arabic/600.css";
import "@xyflow/react/dist/style.css";
import "./index.css";
import { I18nProvider } from "./lib/i18n";
import { Shell } from "./components/Shell";
import { Create } from "./pages/Create";
import { Agents } from "./pages/Agents";
import { Studio } from "./pages/Studio";
import { Talk } from "./pages/Talk";
import { Voices } from "./pages/Voices";

const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { path: "/", element: <Create /> },
      { path: "/agents", element: <Agents /> },
      { path: "/agents/:id", element: <Studio /> },
      { path: "/voices", element: <Voices /> },
    ],
  },
  { path: "/talk/:slug", element: <Talk mode="page" /> },
  { path: "/widget/:slug", element: <Talk mode="widget" /> },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <RouterProvider router={router} />
    </I18nProvider>
  </StrictMode>,
);
