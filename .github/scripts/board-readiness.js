// Sets the project's Readiness and Waiting on fields for each open issue from its open "blocked by" issues.
// Needs GH_TOKEN with the project scope, and OWNER and PROJECT_NUMBER.
const { execFileSync } = require("node:child_process");

const gh = (args) => execFileSync("gh", args, { encoding: "utf8" });
const { OWNER, PROJECT_NUMBER } = process.env;

// shortcut: reads the first 100 items only; paginate once the project has more.
const query = `query($owner: String!, $number: Int!) {
  user(login: $owner) { projectV2(number: $number) {
    id
    fields(first: 50) { nodes { ... on ProjectV2FieldCommon { id name } ... on ProjectV2SingleSelectField { options { id name } } } }
    items(first: 100) { nodes { id content { ... on Issue {
      number state
      subIssues(first: 1) { totalCount }
      blockedBy(first: 20) { nodes { number state } }
    } } } }
  } }
}`;
const project = JSON.parse(
  gh(["api", "graphql", "-f", `query=${query}`, "-f", `owner=${OWNER}`, "-F", `number=${PROJECT_NUMBER}`]),
).data.user.projectV2;

const field = (name) => {
  const f = project.fields.nodes.find((n) => n.name === name);
  if (!f) throw new Error(`Project has no "${name}" field`);
  return f;
};
const readiness = field("Readiness");
const waitingOn = field("Waiting on");
const option = (name) => {
  const o = readiness.options.find((n) => n.name === name);
  if (!o) throw new Error(`Readiness has no "${name}" option`);
  return o.id;
};
const ready = option("Ready");
const blocked = option("Blocked");

for (const item of project.items.nodes) {
  const issue = item.content;
  // Skip pull requests, drafts, closed issues and parent issues.
  if (issue?.number === undefined || issue.state !== "OPEN" || issue.subIssues.totalCount > 0) continue;

  const open = issue.blockedBy.nodes
    .filter((b) => b.state === "OPEN")
    .map((b) => b.number)
    .sort((a, b) => a - b)
    .map((n) => `#${n}`);
  const edit = ["project", "item-edit", "--id", item.id, "--project-id", project.id];
  gh([...edit, "--field-id", readiness.id, "--single-select-option-id", open.length ? blocked : ready]);
  gh([...edit, "--field-id", waitingOn.id, ...(open.length ? ["--text", open.join(", ")] : ["--clear"])]);
  console.log(`#${issue.number}: ${open.length ? `blocked by ${open.join(", ")}` : "ready"}`);
}
