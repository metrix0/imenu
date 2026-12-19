import { renderToStaticMarkup } from "react-dom/server";
import { ArchivedExperiment } from "./AbTestingSection";
import { AB_TEST_HISTORY } from "@/lib/dev/abTestHistory";

jest.mock("@/lib/dev/client", () => ({ devJson: jest.fn() }));
jest.mock("./dashboard.module.css", () => ({}));

test("archive displays the original decision and conversion results", () => {
    const markup = renderToStaticMarkup(<ArchivedExperiment experiment={AB_TEST_HISTORY[0]} />);
    for (const value of ["Encerrado · B adotada", "383", "428", "14,36%", "16,59%", "12,5%", "16,67%", "47,23%", "52,77%", "+15,5%", "+33,3%", "80,7%", "86,6%", "95%"]){
        expect(markup).toContain(value);
    }
});
