// The website itself: a tiny single-page app. It knows the SDK only through `window.Fnara`, like any customer site.
const LIST_DELAY_MS = 1500;
const main = document.querySelector('main');
/** Names of the projects made on this page. */
const created = [];

const clone = (template) => template.content.cloneNode(true);
const viewOf = (path) => document.querySelector(`template[data-path="${path}"]`);

function show() {
  const view = viewOf(location.pathname);
  // The Arabic and the strict page are plain documents: their content is already there.
  if (view) main.replaceChildren(clone(view));
  for (const link of document.querySelectorAll('nav a')) {
    if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  loadProjects();
}

function open(path) {
  history.pushState(null, '', path);
  show();
}

function loadProjects() {
  const list = document.querySelector('#projects');
  if (list) setTimeout(() => list.replaceChildren(clone(document.querySelector('#project-list')), ...created.map(projectItem)), LIST_DELAY_MS);
}

function projectItem(name) {
  const item = document.createElement('li');
  item.textContent = name;
  return item;
}

function openForm() {
  if (!document.querySelector('#project-form')) main.prepend(clone(document.querySelector('#new-project')));
  document.querySelector('#project-form input').focus();
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('a, button');
  if (!target) return;
  if (target.matches('nav a') && viewOf(target.pathname) && !(event.ctrlKey || event.metaKey || event.shiftKey)) {
    event.preventDefault();
    open(target.pathname);
  }
  if (target.dataset.testid === 'new-project') openForm();
  if (target.dataset.start) window.Fnara.start(target.dataset.start);
  if (target.dataset.track) window.Fnara.track(target.dataset.track);
});

document.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = new FormData(event.target).get('project-name');
  created.push(name);
  event.target.remove();
  const list = document.querySelector('#projects');
  if (list) list.append(projectItem(name));
  else open('/projects');
});

addEventListener('popstate', show);

// Opens on hover by script, not by CSS, so that a guide can open it too.
const menu = document.querySelector('.menu');
if (menu) {
  const toggle = (isOpen) => {
    menu.querySelector('[role=menu]').hidden = !isOpen;
    menu.querySelector('[aria-haspopup]').setAttribute('aria-expanded', String(isOpen));
  };
  menu.addEventListener('mouseover', () => toggle(true));
  menu.addEventListener('mouseleave', () => toggle(false));
  // Keyboards and phones have no hover.
  menu.addEventListener('click', (event) => toggle(!event.target.closest('[role=menuitem]')));
  menu.addEventListener('keydown', (event) => event.key === 'Escape' && toggle(false));
  menu.addEventListener('focusout', (event) => !menu.contains(event.relatedTarget) && toggle(false));
}

window.Fnara.identify('demo-person', {
  email: 'person@example.com',
  // The example survey looks for `example` in here.
  company: 'The example company',
  plan: 'trial',
  trial_days_left: 5,
  signed_up_at: '2026-06-01',
});
show();
