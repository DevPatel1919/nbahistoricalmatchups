-- Ask the Court as a chat (F13 Session 8).
--
-- Questions used per UTC day. subject is "c:" + the random id a browser made for
-- Ask the Court, or "n:" + the keyed hash of a network address. Nothing here links
-- to a question: ask_log still has no id. Deleted after two days by the scheduled
-- handler.
CREATE TABLE ask_usage (
  day     TEXT NOT NULL,
  subject TEXT NOT NULL,
  used    INTEGER NOT NULL,
  PRIMARY KEY (day, subject)
) WITHOUT ROWID;

-- How a follow-up was read ("what about their defence?" becomes a full question).
-- NULL when the question was used as typed.
ALTER TABLE ask_log ADD COLUMN asked TEXT;
