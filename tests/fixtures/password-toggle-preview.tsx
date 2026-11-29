import "../../src/styles.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { PasswordVisibilityInput } from "../../src/components/ui/password-visibility-input";

export function PasswordTogglePreview() {
  const [password, setPassword] = useState("");

  return (
    <main className="min-h-screen bg-[#050505] p-8 text-[#F5F5F5]">
      <label htmlFor="password">Contraseña</label>
      <PasswordVisibilityInput
        id="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        className="h-11 bg-[#121212] text-[#F5F5F5]"
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<PasswordTogglePreview />);
