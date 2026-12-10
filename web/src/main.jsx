import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ProveedorApp } from "./comun/contexto.jsx";
import App from "./App.jsx";
import "./estilos/base.css";
import "./estilos/mundos.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ProveedorApp>
      <App />
    </ProveedorApp>
  </StrictMode>,
);
