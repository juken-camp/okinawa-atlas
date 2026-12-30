// A route supplies simulated seconds; a free walker reports the elapsed
// part of an actual step, including its own cap for slow camera frames.
// Rain and wind stay in real time, independent of route preview speed.
export function streetClock() {
  return {
    seconds: 0,
    weather: 0,
    moving: false,
    reset(seconds = 0) {
      this.seconds = seconds;
      this.weather = 0;
      this.moving = false;
    },
    advance(
      awake: boolean, playing: boolean, routeSeconds: number, cameraMs: number, walked: number,
    ) {
      this.moving = awake && (playing || walked > 0);
      const step = this.moving ? walked || Math.max(0, routeSeconds) : 0;
      this.seconds += step;
      // Do not catch up on a long pause when the player first resumes.
      this.weather = step > 0 ? Math.min(0.1, walked || cameraMs / 1000) : 0;
    },
  };
}
