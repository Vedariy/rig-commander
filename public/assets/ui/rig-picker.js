/** The popup lives in the browser's top layer so the compact header cannot clip it. */
export function createRigPicker(root, onChange) {
  const button = root.querySelector('button');
  const group = root.querySelector('[popover]');
  let current = 'all';
  let catalog = [];
  let signature;
  function position() {
    const rect = button.getBoundingClientRect();
    group.style.left = Math.max(8, Math.min(rect.left, innerWidth - group.offsetWidth - 8)) + 'px';
    group.style.top = Math.min(rect.bottom + 4, innerHeight - group.offsetHeight - 8) + 'px';
  }
  function close(restore = true) {
    if (!group.matches(':popover-open')) return;
    group.hidePopover();
    if (restore) button.focus();
  }
  function open() {
    group.querySelector('[role=status]').textContent = '';
    group.showPopover({ source: button });
    position();
    group.querySelector('input')?.focus();
  }
  group.addEventListener('beforetoggle', event => {
    button.setAttribute('aria-expanded', String(event.newState === 'open'));
  });
  button.onclick = event => {
    event.preventDefault();
    if (group.matches(':popover-open')) close();
    else open();
  };
  button.onkeydown = event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); open(); }
  };
  group.onkeydown = event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const boxes = [...group.querySelectorAll('input')];
      const i = boxes.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? boxes.length - 1
        : (i + (event.key === 'ArrowDown' ? 1 : -1) + boxes.length) % boxes.length;
      boxes[next].focus();
    }
  };
  root.addEventListener('keyup', event => {
    if (event.key === 'Tab' && !root.contains(document.activeElement)) close(false);
  });
  document.addEventListener('focusin', event => {
    if (!root.contains(event.target) && event.target.matches(':focus-visible')) close(false);
  });
  window.addEventListener('resize', () => { if (group.matches(':popover-open')) position(); });
  group.onchange = ({ target }) => {
    if (target.dataset.all) return onChange(target.checked ? 'all' : []);
    const ids = current === 'all' ? catalog.map(r => r.rigId) : [...current];
    onChange(target.checked ? [...ids, target.value] : ids.filter(id => id !== target.value));
  };
  return function render(selection, rigs, td) {
    current = selection;
    catalog = rigs;
    const allText = td('hud.allRigs') + ' (' + rigs.length + ')';
    const name = selection === 'all' ? allText : selection.length === 1
      ? rigs.find(r => r.rigId === selection[0])?.name || selection[0]
      : selection.length ? td('rig.selected', { count: selection.length }) : td('rig.none');
    button.textContent = name;
    button.title = name;
    button.setAttribute('aria-label', td('rig.filter') + ' — ' + name);
    group.setAttribute('aria-label', td('rig.filter'));
    const rows = [[null, allText], ...rigs.map(r => [r.rigId,
      (r.status === 'running' ? '🟢 ' : '🟡 ') + r.name + ' (' + r.runningCount + '/' + r.nodeCount + ')'])];
    const key = JSON.stringify(rows);
    if (key !== signature) {
      const focused = group.contains(document.activeElement) ? document.activeElement : null;
      signature = key;
      group.querySelector('.rig-options').replaceChildren(...rows.map(([id, text]) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        if (id === null) input.dataset.all = '1';
        else input.value = id;
        const caption = document.createElement('span');
        caption.textContent = text;
        label.append(input, caption);
        return label;
      }));
      if (focused) ([...group.querySelectorAll('input')].find(input => input.value === focused.value && input.hasAttribute('data-all') === focused.hasAttribute('data-all')) || group.querySelector('input')).focus();
    }
    for (const input of group.querySelectorAll('input')) {
      if (input.dataset.all) {
        input.checked = selection === 'all' || (rigs.length > 0 && selection.length === rigs.length);
        input.indeterminate = !input.checked && selection.length > 0;
      } else input.checked = selection === 'all' || selection.includes(input.value);
    }
  };
}
