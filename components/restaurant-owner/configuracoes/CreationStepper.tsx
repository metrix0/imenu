
"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";

const steps = [
  "/restaurante/criar/cardapio",
  "/restaurante/criar/disponibilidade",
  "/restaurante/criar/loja",
  "/restaurante/criar/localizacao",
];

export default function CreationStepper() {
  const pathname = usePathname();
  const currentStepIndex = pathname === "/restaurante/criar/plus"
    ? steps.length - 1
    : steps.findIndex(step => pathname.includes(step));

  return (
    <div className="bg-white pb-6 sm:pb-10 flex w-full justify-center">
      <nav className="flex items-center w-full gap-2 mx-3 sm:mx-4">
        {steps.map((step, index) => {
          const isActive = index <= currentStepIndex;

          return (
            <Link
              key={step}
              href={step}
              className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden"
            >
              <div
                className="h-full bg-brand panel-primary-action origin-left"
                style={{
                  transform: isActive ? "scaleX(1)" : "scaleX(0)",
                  transition: `
                    transform 500ms cubic-bezier(0.4,0,0.2,1)
                    ${index * 120}ms
                  `,
                }}
              />
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
