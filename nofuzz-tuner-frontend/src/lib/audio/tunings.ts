export type TuningPreset = {
	id: string;
	label: string;
	note_names: string[];
	freqs: number[];
};

/* Instrument presets - different instruments need different processing */
export type InstrumentPresetType = 'acoustic' | 'electric-clean' | 'electric-distorted' | 'classical' | 'bass' | 'extended-range';

export const INSTRUMENT_PRESETS: { id: InstrumentPresetType; label: string; description: string }[] = [
	{ id: 'acoustic', label: 'Acoustic', description: 'Standard acoustic guitar' },
	{ id: 'electric-clean', label: 'Electric (Clean)', description: 'Electric guitar, clean tone' },
	{ id: 'electric-distorted', label: 'Electric (Distorted)', description: 'Electric guitar with distortion/overdrive' },
	{ id: 'classical', label: 'Classical/Nylon', description: 'Nylon string classical guitar' },
	{ id: 'bass', label: 'Bass', description: 'Electric or acoustic bass' },
	{ id: 'extended-range', label: 'Extended Range', description: '7/8 string guitars' },
];

/* Tuning selections */
export const TUNINGS: TuningPreset[] = [
	// Standard 6-string tunings
	{
		id: 'standard-e',
		label: 'Standard E',
		note_names: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
		freqs: [82.41, 110.00, 146.83, 196.00, 246.94, 329.63],
	},
	{
		id: 'flat-e',
		label: 'Eb / Half-step Down',
		note_names: ['Eb2', 'Ab2', 'Db3', 'Gb3', 'Bb3', 'Eb4'],
		freqs: [77.78, 103.83, 138.59, 185.00, 233.08, 311.13],
	},
	{
		id: 'drop-d',
		label: 'Drop D',
		note_names: ['D2', 'A2', 'D3', 'G3', 'B3', 'E4'],
		freqs: [73.42, 110.00, 146.83, 196.00, 246.94, 329.63],
	},
	{
		id: 'd-standard',
		label: 'D Standard (Full step down)',
		note_names: ['D2', 'G2', 'C3', 'F3', 'A3', 'D4'],
		freqs: [73.42, 98.00, 130.81, 174.61, 220.00, 293.66],
	},
	{
		id: 'open-g',
		label: 'Open G',
		note_names: ['D2', 'G2', 'D3', 'G3', 'B3', 'D4'],
		freqs: [73.42, 98.00, 146.83, 196.00, 246.94, 293.66],
	},
	{
		id: 'dadgad',
		label: 'DADGAD',
		note_names: ['D2', 'A2', 'D3', 'G3', 'A3', 'D4'],
		freqs: [73.42, 110.00, 146.83, 196.00, 220.00, 293.66],
	},
	// 7-string guitar tunings
	{
		id: '7-string-standard',
		label: '7-String Standard (B)',
		note_names: ['B1', 'E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
		freqs: [61.74, 82.41, 110.00, 146.83, 196.00, 246.94, 329.63],
	},
	{
		id: '7-string-drop-a',
		label: '7-String Drop A',
		note_names: ['A1', 'E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
		freqs: [55.00, 82.41, 110.00, 146.83, 196.00, 246.94, 329.63],
	},
	// 8-string guitar tuning
	{
		id: '8-string-standard',
		label: '8-String Standard (F#)',
		note_names: ['F#1', 'B1', 'E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
		freqs: [46.25, 61.74, 82.41, 110.00, 146.83, 196.00, 246.94, 329.63],
	},
	// Ukulele
	{
		id: 'ukulele-gcea',
		label: 'Ukulele GCEA',
		note_names: ['G4', 'C4', 'E4', 'A4'],
		freqs: [392.00, 261.63, 329.63, 440.00],
	},
	// Bass tunings
	{
		id: 'bass-e',
		label: 'Bass 4-String EADG',
		note_names: ['E1', 'A1', 'D2', 'G2'],
		freqs: [41.20, 55.00, 73.42, 98.00],
	},
	{
		id: 'bass-5-string',
		label: 'Bass 5-String BEADG',
		note_names: ['B0', 'E1', 'A1', 'D2', 'G2'],
		freqs: [30.87, 41.20, 55.00, 73.42, 98.00],
	},
	{
		id: 'bass-drop-d',
		label: 'Bass Drop D',
		note_names: ['D1', 'A1', 'D2', 'G2'],
		freqs: [36.71, 55.00, 73.42, 98.00],
	},
];
