/** The words an agent first wrote, one press away, where the hub said them again in plainer ones (VAN-0014 point 5). */
export const FirstSaid = ({ text }: { readonly text: string }) => (
  <details className="nt-first">
    <summary>As the agent wrote it</summary>
    <p dir="auto">{text}</p>
  </details>
);
