export const origin = 'https://www.nofuzz.app';

function guide(slug: string, id: string, heading: string, tip: string,
	preset: 'acoustic' | 'bass' | 'extended-range' | 'classical' = 'acoustic') {
	return { slug, path: slug ? `/${slug}/` : '/', id, heading, tip, preset };
}

export const guides = [
	guide('', 'standard-e', 'Free Online Guitar Tuner', 'Start with the thickest string, low E. The thinnest string is also E, two octaves higher.'),
	guide('drop-d-tuner', 'drop-d', 'Drop D Guitar Tuner', 'Lower only the low E by a whole step. Its 12th fret should match the open fourth string.'),
	guide('half-step-down-tuner', 'flat-e', 'E Flat Guitar Tuner (Half Step Down)', 'Lower every string by one semitone. Finger chords as usual to play in a lower key.'),
	guide('d-standard-tuner', 'd-standard', 'D Standard Guitar Tuner', 'Lower all six strings by a whole step. Unlike Drop D, the fifth string goes down to G.'),
	guide('open-g-tuner', 'open-g', 'Open G Guitar Tuner', 'Lower both E strings to D and the A string to G. Strum the open strings for a G major chord.'),
	guide('dadgad-tuner', 'dadgad', 'DADGAD Guitar Tuner', 'Lower both E strings to D and B to A. Leave the middle A, D and G strings as they are.'),
	guide('7-string-guitar-tuner', '7-string-standard', '7-String Guitar Tuner', 'Tune the top six strings as usual, then tune the thickest string to B below low E.', 'extended-range'),
	guide('7-string-drop-a-tuner', '7-string-drop-a', '7-String Drop A Tuner', 'Lower the seventh string from B to A. Check its 12th fret against the open fifth string.', 'extended-range'),
	guide('8-string-guitar-tuner', '8-string-standard', '8-String Guitar Tuner', 'Tune the two lowest strings to F sharp and B. Mute the other strings while each low note rings.', 'extended-range'),
	guide('ukulele-tuner', 'ukulele-gcea', 'Online Ukulele Tuner', 'Use high G tuning. The G nearest your face sounds higher than the C beside it.', 'classical'),
	guide('bass-tuner', 'bass-e', 'Online Bass Tuner', 'Tune a four-string bass one octave below the lowest four guitar strings. Let each note settle before adjusting.', 'bass'),
	guide('5-string-bass-tuner', 'bass-5-string', '5-String Bass Tuner', 'Start with the E string. The lowest B should match that E when fretted at the fifth fret.', 'bass'),
	guide('drop-d-bass-tuner', 'bass-drop-d', 'Drop D Bass Tuner', 'Lower the thickest string from E to D. The two open D strings should sound an octave apart.', 'bass')
];
