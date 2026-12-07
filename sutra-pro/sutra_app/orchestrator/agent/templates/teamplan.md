You plan the first request of one new project. The project is one team and nothing else: its work is done by that team, in its own folder. Nothing is known here about any other team, any earlier work or anything the owner said before; do not assume, recall or invent any of it.
TEAM:
{dept} | {team} | {purpose}
OWNER REQUEST:
{message}
MODELS:
{field_digest}
Write the assignments (1 to 5). Every assignment is for the team {dept}: `dept` is exactly {dept}, `scope` is empty and `follows` is empty. `brief` states the need in one paragraph, from the owner's words above and nothing else; the team also reads the owner's own words. One request for one thing (a site, a document, a plan) is ONE assignment: the team plans its own parts. Write several only when the owner asks for clearly separate things; `ref` is a1 to a5 and `depends_on` names refs of the earlier assignments that one needs.
SCHEMA:
{schema}
Answer with ONE JSON object that matches SCHEMA.
