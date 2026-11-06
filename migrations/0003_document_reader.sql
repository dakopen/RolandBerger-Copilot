-- Lets a user open a whole document, and lets the library group documents by product line.
-- body holds the document as Markdown. Reading it passes the same role check as reading a passage.
ALTER TABLE documents ADD COLUMN product_line TEXT NOT NULL DEFAULT 'Company-wide';
ALTER TABLE documents ADD COLUMN summary TEXT NOT NULL DEFAULT '';
ALTER TABLE documents ADD COLUMN body TEXT NOT NULL DEFAULT '';
