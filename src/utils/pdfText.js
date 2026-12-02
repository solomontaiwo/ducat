// jsPDF's built-in Helvetica encodes Latin-1 plus the euro sign. Everything
// else is replaced by the closest encodable text instead of being dropped, so
// Polish, Romanian and Swedish words stay readable ("Łódź" → "Lodz").
const ENCODABLE = /[\x20-\x7E\xA0-\xFF€]/;

const STANDALONE_LETTERS = { ł: "l", Ł: "L", đ: "d", Đ: "D", ı: "i" };

const PUNCTUATION = [
  [/[–—]/g, "-"],
  [/−/g, "-"],
  [/[‘’]/g, "'"],
  [/[“”„]/g, '"'],
  [/…/g, "..."],
  [/[\u202F\u2009]/g, "\u00A0"],
];

/** The text with every character the PDF font cannot draw replaced or removed. */
export const toPdfText = (value) => {
  let text = String(value ?? "");
  for (const [pattern, replacement] of PUNCTUATION) text = text.replace(pattern, replacement);
  let result = "";
  for (const character of text) {
    if (ENCODABLE.test(character)) {
      result += character;
      continue;
    }
    const base = STANDALONE_LETTERS[character] ?? character.normalize("NFD").replace(/[̀-ͯ]/g, "");
    result += [...base].filter((part) => ENCODABLE.test(part)).join("");
  }
  return result;
};
