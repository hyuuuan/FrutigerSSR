/** Times a sampled frame between two ordered markers on the same WebGPU queue. */
export class GpuTimer {
  private readonly queries;
  private readonly resolved;
  private readonly readback;
  private readonly markerTarget;
  private pending = false;
  private disposed = false;
  latest?: number;

  constructor(private readonly device: GPUDevice) {
    this.markerTarget = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.queries = device.createQuerySet({ type: 'timestamp', count: 2 });
    this.resolved = device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.readback = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  }

  begin() {
    if (this.pending || this.disposed) return false;
    this.pending = true;
    const commands = this.device.createCommandEncoder({ label: 'Frame timing start' });
    this.marker(commands, 0);
    this.device.queue.submit([commands.finish()]);
    return true;
  }

  end() {
    const commands = this.device.createCommandEncoder({ label: 'Frame timing end' });
    this.marker(commands, 1);
    commands.resolveQuerySet(this.queries, 0, 2, this.resolved, 0);
    commands.copyBufferToBuffer(this.resolved, 0, this.readback, 0, 16);
    this.device.queue.submit([commands.finish()]);
    this.readback.mapAsync(GPUMapMode.READ).then(() => {
      if (this.disposed) return;
      const [begin, end] = new BigUint64Array(this.readback.getMappedRange());
      if (end > begin) this.latest = Number(end - begin) / 1e6;
      this.readback.unmap();
    }).catch(() => {}).finally(() => { this.pending = false; });
  }

  private marker(encoder: GPUCommandEncoder, index: number) {
    encoder.beginRenderPass({
      colorAttachments: [{
        view: this.markerTarget.createView(), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0],
      }],
      timestampWrites: { querySet: this.queries, beginningOfPassWriteIndex: index }
    }).end();
  }

  dispose() {
    this.disposed = true;
    this.markerTarget.destroy();
    this.queries.destroy();
    this.resolved.destroy();
    this.readback.destroy();
  }
}
