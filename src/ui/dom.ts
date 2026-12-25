export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const show = (el: HTMLElement, on = true) => el.classList.toggle('hidden', !on);
export const onTap = (el: HTMLElement, fn: (e: Event) => void) => {
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    fn(e);
  });
};
