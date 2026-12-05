import { renderToStaticMarkup } from "react-dom/server";
import { faPlus } from "@fortawesome/free-solid-svg-icons";
import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import { Plus } from "lucide-react";
import PanelAppearance from "./PanelAppearance";
import { PanelIcon, iconVariants, WhatsAppButtonIcon } from "./PanelIcon";

test("native Lucide icons do not depend on the surrounding theme", () => {
    const icon = <PanelIcon icon={Plus} className="text-xl" />;
    const markup = renderToStaticMarkup(icon);
    expect(markup).toContain("lucide-plus");
    expect(markup).toContain('stroke-width="1.75"');
    expect(renderToStaticMarkup(<PanelAppearance>{icon}</PanelAppearance>)).toContain(markup);
});

test("explicit Font Awesome glyphs are never silently replaced", () => {
    for (const icon of [faPlus, faWhatsapp]) {
        const markup = renderToStaticMarkup(<PanelAppearance><PanelIcon icon={icon} /></PanelAppearance>);
        expect(markup).toContain("svg-inline--fa");
        expect(markup).not.toContain("lucide");
    }
});

test("shared UI selects explicitly declared public and panel glyphs", () => {
    const icon = <PanelIcon icon={iconVariants(Plus, faPlus)} />;
    expect(renderToStaticMarkup(icon)).toContain("svg-inline--fa");
    expect(renderToStaticMarkup(<PanelAppearance>{icon}</PanelAppearance>)).toContain("lucide-plus");
});

test("WhatsApp button icons use the optical size exception only in the panel", () => {
    const markup = renderToStaticMarkup(<PanelAppearance><WhatsAppButtonIcon /></PanelAppearance>);
    expect(markup).toContain("panel-whatsapp-button-icon");
    expect(markup).toContain('width="20"');
    expect(markup).toContain('height="20"');
    expect(markup).toContain('stroke-width="1.75"');
    expect(renderToStaticMarkup(<WhatsAppButtonIcon />)).toContain("svg-inline--fa");
});

test("explicit Lucide icon size preserves intentional size variants", () => {
    const markup = renderToStaticMarkup(<PanelIcon icon={Plus} iconSize={12} />);
    expect(markup).toContain('width="12"');
    expect(markup).toContain('height="12"');
    expect(markup).toContain('stroke-width="1.75"');
});
