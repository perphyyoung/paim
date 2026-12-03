/** 等待程序化滚动完成；老浏览器回退到 scrollend + idle timeout。 */
export async function scrollElementToAsync(
  el: HTMLElement,
  options: ScrollToOptions,
): Promise<void> {
  const result = el.scrollTo(options) as unknown;
  if (result instanceof Promise) {
    await result;
    return;
  }
  await new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (timer) clearTimeout(timer);
      el.removeEventListener("scrollend", finish);
      el.removeEventListener("scroll", onScroll);
      resolve();
    };
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(finish, 100);
    };
    el.addEventListener("scrollend", finish, { once: true });
    el.addEventListener("scroll", onScroll, { passive: true });
    timer = setTimeout(finish, 100);
  });
}

export function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}
