// Layout tasks: each describes two layouts in words; the model must ask which one the user prefers,
// with a preview per layout. Graded against the expected structure (after normalize: untitled
// single-child wrappers collapse) and the words each preview must contain.

export type Expect = { id: string; label: string; describe: string; skeleton: string; words: string[] };
export type Task = { id: string; subject: string; options: Expect[] };

export const TASKS: Task[] = [
  { id: 'dashboard', subject: 'an analytics dashboard', options: [
    { id: 'a', label: 'Sidebar', describe: 'A row: on the left a narrow column (flex 1) titled "Nav" holding a list Home, Reports, Settings; on the right a wide column (flex 3) holding a title-style text "Active users 1,284" and below it a row of two titled cards, "Signups" with the text 312 and "Churn" with the text 2.1%.',
      skeleton: 'row(col["nav"](list#3),col[f3](text,row(col["signups"](text),col["churn"](text))))', words: ['Home', 'Reports', 'Settings', '1,284', '312', '2.1%'] },
    { id: 'b', label: 'Top tabs', describe: 'A column: first a row of three buttons Home, Reports, Settings; then a title-style text "Active users 1,284"; then a placeholder labelled "line chart".',
      skeleton: 'col(row(button,button,button),text,placeholder)', words: ['Home', 'Reports', 'Settings', '1,284', 'line chart'] } ] },
  { id: 'login', subject: 'a sign-in screen', options: [
    { id: 'a', label: 'Single form', describe: 'One column titled "Sign in" holding an input "Email", an input "Password" and a button "Sign in".',
      skeleton: 'col["sign in"](input,input,button)', words: ['Email', 'Password'] },
    { id: 'b', label: 'Split', describe: 'A row: on the left a placeholder "illustration" with flex 2; on the right a column with flex 3 titled "Sign in" holding an input "Email", an input "Password" and a button "Sign in".',
      skeleton: 'row(placeholder[f2],col[f3,"sign in"](input,input,button))', words: ['illustration', 'Email', 'Password'] } ] },
  { id: 'members', subject: 'a team members page', options: [
    { id: 'a', label: 'Table', describe: 'A table with the columns Name, Plan, Seats and two rows: Ada, Pro, 5 and Lin, Free, 1.',
      skeleton: 'table', words: ['Name', 'Plan', 'Seats', 'Ada', 'Lin'] },
    { id: 'b', label: 'Fields', describe: 'A column of three label/value fields: Name: Ada, Plan: Pro, Seats: 5.',
      skeleton: 'col(field,field,field)', words: ['Name', 'Plan', 'Seats', 'Ada', 'Pro'] } ] },
  { id: 'pricing', subject: 'a pricing page', options: [
    { id: 'a', label: 'Cards', describe: 'A row of three titled cards, "Free", "Pro" and "Team"; each holds a text with its price ($0, $12, $30) and a button "Choose".',
      skeleton: 'row(col["free"](text,button),col["pro"](text,button),col["team"](text,button))', words: ['$0', '$12', '$30', 'Choose'] },
    { id: 'b', label: 'Comparison', describe: 'A table with the columns Plan, Price and three rows: Free $0, Pro $12, Team $30.',
      skeleton: 'table', words: ['Plan', 'Price', 'Free', 'Pro', 'Team', '$12'] } ] },
  { id: 'mail', subject: 'an email client', options: [
    { id: 'a', label: 'Three panes', describe: 'A row of three titled columns: "Folders" (flex 1) with a list Inbox, Sent, Drafts; "Messages" (flex 2) with a list of three subjects: Invoice, Lunch, Release; "Reading" (flex 3) with a title-style text "Invoice" and a placeholder "message body".',
      skeleton: 'row(col["folders"](list#3),col[f2,"messages"](list#3),col[f3,"reading"](text,placeholder))', words: ['Inbox', 'Sent', 'Drafts', 'Lunch', 'message body'] },
    { id: 'b', label: 'Two panes', describe: 'A row of two titled columns: "Messages" (flex 1) with a list Invoice, Lunch, Release; "Reading" (flex 2) with a title-style text "Invoice" and a placeholder "message body".',
      skeleton: 'row(col["messages"](list#3),col[f2,"reading"](text,placeholder))', words: ['Lunch', 'Release', 'message body'] } ] },
  { id: 'checkout', subject: 'a checkout screen', options: [
    { id: 'a', label: 'Stacked', describe: 'A column: first a column titled "Order" holding a table with the columns Item, Qty and two rows (Mug, 2 and Tee, 1), a divider, and a field Total: $34; then a button "Pay".',
      skeleton: 'col(col["order"](table,divider,field),button)', words: ['Item', 'Qty', 'Mug', 'Tee', 'Total', '$34', 'Pay'] },
    { id: 'b', label: 'Side by side', describe: 'A row: a column with flex 2 titled "Shipping" holding an input "Address" and an input "City"; a column with flex 1 titled "Summary" holding a field Total: $34 and a button "Pay".',
      skeleton: 'row(col[f2,"shipping"](input,input),col["summary"](field,button))', words: ['Address', 'City', 'Total', '$34', 'Pay'] } ] },
  { id: 'profile', subject: 'a profile header', options: [
    { id: 'a', label: 'Inline', describe: 'A row: a placeholder "avatar" (flex 1), then a column with flex 3 holding a title-style text "Ada Park" and a muted text "Staff engineer".',
      skeleton: 'row(placeholder,col[f3](text,text))', words: ['avatar', 'Ada Park', 'Staff engineer'] },
    { id: 'b', label: 'Centered', describe: 'A column: a placeholder "avatar", a title-style text "Ada Park" and a muted text "Staff engineer", all centered.',
      skeleton: 'col(placeholder,text,text)', words: ['avatar', 'Ada Park', 'Staff engineer'] } ] },
  { id: 'kanban', subject: 'a task board', options: [
    { id: 'a', label: 'Columns', describe: 'A row of three titled columns: "To do" with a list Write spec, Review PR; "Doing" with a list Fix login; "Done" with a list Release 1.2, Update docs, Triage.',
      skeleton: 'row(col["to do"](list#2),col["doing"](list#1),col["done"](list#3))', words: ['Write spec', 'Fix login', 'Release 1.2'] },
    { id: 'b', label: 'Stacked', describe: 'A column of the same three titled sections stacked top to bottom: "To do" with a list Write spec, Review PR; "Doing" with a list Fix login; "Done" with a list Release 1.2, Update docs, Triage.',
      skeleton: 'col(col["to do"](list#2),col["doing"](list#1),col["done"](list#3))', words: ['Write spec', 'Fix login', 'Triage'] } ] },
  { id: 'search', subject: 'a search page', options: [
    { id: 'a', label: 'Simple', describe: 'A column: a row holding an input "Search" with flex 3 and a button "Go"; below it a list of three results: Alpha, Beta, Gamma.',
      skeleton: 'col(row(input[f3],button),list#3)', words: ['Search', 'Go', 'Alpha', 'Gamma'] },
    { id: 'b', label: 'With filters', describe: 'A row: a column with flex 1 titled "Filters" holding a list Price, Brand; a column with flex 3 holding a row (an input "Search" with flex 3 and a button "Go") and below it a list Alpha, Beta, Gamma.',
      skeleton: 'row(col["filters"](list#2),col[f3](row(input[f3],button),list#3))', words: ['Price', 'Brand', 'Search', 'Go', 'Beta'] } ] },
  { id: 'stats', subject: 'a stats overview', options: [
    { id: 'a', label: 'One row', describe: 'A row of four titled cards: "Users" with the text 1,284; "Revenue" with $9,310; "Orders" with 412; "Refunds" with 7.',
      skeleton: 'row(col["users"](text),col["revenue"](text),col["orders"](text),col["refunds"](text))', words: ['1,284', '$9,310', '412'] },
    { id: 'b', label: 'Grid', describe: 'A 2 by 2 grid: a column of two rows; the first row holds the titled cards "Users" (1,284) and "Revenue" ($9,310); the second row holds "Orders" (412) and "Refunds" (7).',
      skeleton: 'col(row(col["users"](text),col["revenue"](text)),row(col["orders"](text),col["refunds"](text)))', words: ['1,284', '$9,310', '412'] } ] },
];

export function prompt(t: Task): string {
  return [
    `I'm choosing between two layouts for ${t.subject}. Use the ask_user tool to ask me which one I prefer: one question with id "layout", title "Layout", choice "one", and one option per layout below, each with a preview drawn exactly as described (no extra elements).`,
    '',
    ...t.options.map((o) => `Option id "${o.id}", label "${o.label}": ${o.describe}`),
    '',
    'After I answer, reply with one sentence naming my choice.',
  ].join('\n');
}
