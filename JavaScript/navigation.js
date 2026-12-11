(() => {
  const navigation = document.querySelector('.gnb-container');
  if (!navigation) return;

  const readScroll = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    return Math.max(0, Math.min(window.scrollY, max));
  };
  const topZone = 64;
  const scrollThreshold = 12;
  let previous = readScroll();
  let directionStart = previous;
  let direction = 0;

  window.addEventListener('scroll', () => {
    const current = readScroll();
    const nextDirection = Math.sign(current - previous);
    if (!nextDirection) return;
    if (nextDirection !== direction) {
      direction = nextDirection;
      directionStart = previous;
    }
    previous = current;

    if (current <= topZone) {
      navigation.classList.remove('is-scroll-hidden');
      document.querySelector('.site-menu')?.classList.remove('is-scroll-hidden');
    } else if (Math.abs(current - directionStart) >= scrollThreshold) {
      navigation.classList.toggle('is-scroll-hidden', direction > 0);
      document.querySelector('.site-menu')?.classList.toggle('is-scroll-hidden', direction > 0);
    }
  }, { passive: true });
})();
