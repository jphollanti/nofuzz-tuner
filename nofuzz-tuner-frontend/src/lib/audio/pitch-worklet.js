// Send blocks directly to the DSP worker. The render thread only copies input.
class PitchWorkletProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.port.onmessage = ({ data }) => { this.output = data; };
        this.buffer = new Float32Array(512);
        this.used = 0;
    }

    /** @param {Float32Array[][]} inputs */
    process(inputs) {
        const channel = inputs[0]?.[0];
        if (!channel || !this.output) return true;
        for (const sample of channel) {
            this.buffer[this.used++] = sample;
            if (this.used === this.buffer.length) {
                this.output.postMessage(this.buffer);
                this.used = 0;
            }
        }
        return true;
    }
}

registerProcessor('pitch-worklet', PitchWorkletProcessor);
