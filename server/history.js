export const STEP_MS = 4000;
export const POINTS = 300; // 20 minutes

/** Tempo and energy of the last minutes, kept on the master so that every station shows the same curve. */
export class History {
  constructor() { this.points = []; this.sum = 0; this.count = 0; }

  /** Energy arrives many times per second; each point stores the average. */
  addEnergy(v) { this.sum += v; this.count++; }

  /** Closes the running interval. A point is [bpm, energy 0..1, calm 0|1, measured from music 0|1]. */
  close({ bpm, calm, heard }) {
    const point = [Math.round(bpm * 10) / 10, this.count ? Math.round((this.sum / this.count) * 100) / 100 : 0, calm ? 1 : 0, heard ? 1 : 0];
    this.sum = 0; this.count = 0;
    this.points.push(point);
    if (this.points.length > POINTS) this.points.shift();
    return point;
  }
}
