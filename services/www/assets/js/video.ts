// Video shortcode: a poster can't vary by <source>, so a phone gets its own
// still here; under reduced motion the loop starts paused (controls still play).

const phone = matchMedia("(max-width: 639px)").matches;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

for (const video of document.querySelectorAll<HTMLVideoElement>("figure.video video")) {
  if (phone && video.dataset.posterMobile) video.poster = video.dataset.posterMobile;
  if (still) {
    video.autoplay = false;
    video.pause();
  }
}

export {};
