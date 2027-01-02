// The steps for setting up Google once, one small action each. The app and Help show the same ones:
// tests/setup.mjs takes their pictures (pictures/setup-<id>.webp) and writes the steps into how-to.html.
// A step: id, where it happens, what to do, more about it, what you see next, what its picture shows. button: one the app adds
export const WHERE = { app: 'Golf tab', google: 'Google tab', small: 'Small Google window' };
export const ONCE = [
  ['Open Google’s script page', [
    { id: 'page', at: 'google', button: 'open', do: 'Open Google in a second tab', more: 'Use a computer and a regular browser window. A private window forgets the setup when you close it. The page is <b>script.google.com</b>.', see: '<b>Apps Script</b>. If <b>New project</b> is at the left, go to step 5. If it’s a page about automating Google Workspace, you’re in the right place, so go to step 2.', alt: 'Google’s page about Apps Script, with a blue Sign in button' },
    { id: 'signin', at: 'google', do: 'Click the blue “Sign in”', more: 'If the button says <b>Start scripting</b>, you’re signed in already, so go to step 4.', see: 'Google’s sign-in page.', alt: 'The blue Sign in button' },
    { id: 'login', at: 'google', do: 'Sign in to your Google account', more: 'Use the one that will hold your trips. Choose it from the list, or type its email, and then its password.', see: 'The same page as before, now with <b>Start scripting</b>.', alt: 'Google’s sign-in box, with your account to choose' },
    { id: 'start', at: 'google', do: 'Click “Start scripting”', more: 'If a pop-up asks you to join the Google Developer Program, click <b>Dismiss</b> first.', see: '<b>My Projects</b>, with <b>New project</b> at the top left.', alt: 'The Start scripting button, and Dismiss on the pop-up' },
    { id: 'account', at: 'google', do: 'Check which account it is', more: 'Click the round picture at the top right. An account with no other private sheets is best, because Google lets this script open any sheet in the account.', see: 'The email you want. If it’s another one, choose the right one there.', alt: 'The round account picture at the top right of My Projects' }]],
  ['Put the script in', [
    { id: 'new', at: 'google', do: 'Click “New project”', more: 'It’s at the top left.', see: '<b>Untitled project</b> at the top, and a few lines of code.', alt: 'The New project button at the top left' },
    { id: 'copy', at: 'app', button: 'copy', do: 'Copy the script', more: 'Come back to this tab, and click <b>Copy the script</b>.', see: 'A message that says <b>Script copied</b>.', alt: 'The Copy the script button in this app' },
    { id: 'select', at: 'google', do: 'Select the old code', more: 'Go to the Google tab. Click once on the code, then press <b>⌘A</b>. On Windows, press <b>Ctrl+A</b>.', see: 'All of the code is highlighted.', alt: 'The short code that was there, all highlighted' },
    { id: 'delete', at: 'google', do: 'Delete it', more: 'Press the <b>Delete</b> key.', see: 'The code area is empty.', alt: 'The empty code area' },
    { id: 'paste', at: 'google', do: 'Paste the new script', more: 'Press <b>⌘V</b>. On Windows, press <b>Ctrl+V</b>.', see: 'Hundreds of lines of code, and <b>Unsaved changes</b> at the top.', alt: 'The code area full of code' },
    { id: 'name', at: 'google', do: 'Name the project', more: 'Click <b>Untitled project</b>. Type <b>Golf trip script</b>, then click <b>Rename</b>.', see: '<b>Golf trip script</b> at the top.', alt: 'The box for the project’s name' },
    { id: 'save', at: 'google', do: 'Save it', more: 'Click the small disk above the code, or press <b>⌘S</b>. On Windows, press <b>Ctrl+S</b>.', see: '<b>Unsaved changes</b> goes away.', alt: 'The small disk button above the code' }]],
  ['Turn it on', [
    { id: 'deploy', at: 'google', do: 'Click “Deploy”, then “New deployment”', more: '<b>Deploy</b> is the blue button at the top right.', see: 'A box named <b>New deployment</b>.', alt: 'The Deploy menu, with New deployment' },
    { id: 'type', at: 'google', do: 'Click the gear, then “Web app”', more: 'The gear is beside <b>Select type</b>. If <b>Web app</b> is there already, go on.', see: 'Boxes for <b>Execute as</b> and <b>Who has access</b>.', alt: 'The gear beside Select type, and Web app in its menu' },
    { id: 'me', at: 'google', do: 'Set “Execute as” to “Me”', more: 'It may say <b>Me</b> already. You can leave the description empty.', see: '<b>Me</b>, and your email.', alt: 'Execute as, set to Me' },
    { id: 'anyone', at: 'google', do: 'Set “Who has access” to “Anyone”', more: 'Choose plain <b>Anyone</b>, not <b>Anyone with Google account</b>. Golfers can then vote without a Google account, and each one still needs their own link.', see: '<b>Anyone</b> in the box.', alt: 'The choices for Who has access, with Anyone last' },
    { id: 'deploy2', at: 'google', do: 'Click the blue “Deploy”', more: 'It’s at the bottom right of the box.', see: 'After a few seconds, a button named <b>Authorize access</b>.', alt: 'The Deploy button at the bottom of the box' }]],
  ['Give permission', [
    { id: 'authorize', at: 'google', do: 'Click “Authorize access”', more: 'Google asks once, because the script is new.', see: 'A small new window. If nothing opens, allow pop-ups for script.google.com and click it again.', alt: 'The Authorize access button' },
    { id: 'choose', at: 'small', do: 'Choose your account', more: 'Use the same account as before.', see: 'A warning that says <b>Google hasn’t verified this app</b>. That’s expected, because the script is your own copy.', alt: 'The list of accounts' },
    { id: 'unsafe', at: 'small', do: 'Click “Go to Golf trip script (unsafe)”', more: 'If you don’t see it, click <b>Advanced</b> first. Don’t click <b>Back to safety</b>. Google says “unsafe” for any script it hasn’t checked.', see: 'A page that says the script wants access to your Google Account.', alt: 'The warning, with the Go to Golf trip script link' },
    { id: 'allow', at: 'small', do: 'Click “Allow”', more: 'If there’s a box to check beside Google Sheets, check it first. The button may say <b>Continue</b>. Google lets the script see, edit, create and delete all your Google Sheets, but it only opens the ones it makes.', see: 'The small window closes by itself.', alt: 'What the script asks for, and the Allow button' },
    { id: 'link', at: 'google', do: 'Copy the Web app link', more: 'Click <b>Copy</b> under <b>Web app</b>, not under Deployment ID.', see: 'A link that starts with <b>https://script.google.com</b> and ends with <b>/exec</b>.', alt: 'The Web app link, with Copy under it' }]]
];
export const LAST = 'Connect it to the app';
// draw(step) gives the button a step has, if any
export function steps(draw = () => '', at = 'pictures/') {
  let n = 0;
  return ONCE.map(([title, list], i) => `<section class="panel once"><h2>Part ${i + 1}. ${title}</h2><ol start="${n + 1}">${list.map(s => `<li><div><p class="where2"><span class="n">${++n}</span><span class="tab ${s.at}">${WHERE[s.at]}</span></p><h3>${s.do}</h3><p>${s.more}</p>${draw(s)}<p class="see"><b>You should see:</b> ${s.see}</p></div><img src="${at}setup-${s.id}.webp" width="1200" height="690" loading="lazy" alt="${s.alt}"></li>`).join('')}</ol></section>`).join('\n');
}
export const COUNT = ONCE.reduce((n, p) => n + p[1].length, 0);
