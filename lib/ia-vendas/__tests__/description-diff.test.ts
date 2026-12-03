import { descriptionDiff } from "../descriptionDiff";

const before = "Leve 5 unidades grandes pagando 4. Escolha os 5 sabores que deseja e monte seu combo.";
const after = "Leve 5 hambúrgueres grandes pagando 4. Escolha os 5 sabores e monte seu combo.";

test("shares unchanged words, showing only the replacement and removed phrase", () => {
  expect(descriptionDiff(before, after)).toEqual([
    { kind: "equal", text: "Leve 5 " },
    { kind: "removed", text: "unidades " },
    { kind: "added", text: "hambúrgueres " },
    { kind: "equal", text: "grandes pagando 4. Escolha os 5 sabores " },
    { kind: "removed", text: "que deseja " },
    { kind: "equal", text: "e monte seu combo." },
  ]);
});

test.each([
  [before, after], ["", "Novo texto."], ["Texto antigo.", ""],
  ["Igual", "Igual"], ["Um.\nDois!", "Um.\nTrês!"],
  ["  Café,  queijo!", "Café, queijo."], ["A", "B"],
  [Array(600).fill("velho ").join(""), Array(600).fill("novo ").join("")],
])("each version can be reconstructed losslessly", (oldText, newText) => {
  const parts = descriptionDiff(oldText, newText);
  expect(parts.filter(part => part.kind !== "added").map(part => part.text).join("")).toBe(oldText);
  expect(parts.filter(part => part.kind !== "removed").map(part => part.text).join("")).toBe(newText);
});
