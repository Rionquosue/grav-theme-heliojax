// Landmarks: lat/lon in degrees (north / east positive).
// `images` is optional: [{ src, caption }]. When omitted, placeholder plates are generated.
export const LANDMARKS = [
	{
		name: 'Vashti Caldera', lat: 18.4, lon: -38.0, type: 'Volcanic',
		summary: [
			'A collapsed shield volcano forty kilometres across, its floor a glassy plain of cooled basalt.',
			'Survey crews report vent temperatures rising each cycle. The settlement of Lowfire clings to the southern rim.',
		],
	},
	{
		name: 'The Ember Steppe', lat: 42.0, lon: 12.5, type: 'Grassland',
		summary: [
			'Rust-coloured grass runs unbroken for a thousand kilometres, burning in seasonal fire fronts that the herders follow.',
			'The steppe clans keep no maps; routes are sung and passed down.',
		],
	},
	{
		name: 'Port Ossory', lat: -8.2, lon: 64.0, type: 'Settlement',
		summary: [
			'The largest deep-water harbour on the eastern shelf, built over the ribcage of something that washed ashore before records began.',
			'Trade charter held by the Ossory Compact.',
		],
	},
	{
		name: 'Kethran Rift', lat: 5.5, lon: 128.0, type: 'Rift valley',
		summary: [
			'A tectonic scar where two plates pull apart at a measurable rate. The rift floor is four kilometres below the surrounding plateau.',
			'Seismic stations line both walls.',
		],
	},
	{
		name: 'Glasswater Basin', lat: -34.0, lon: -72.0, type: 'Lake',
		summary: [
			'An endorheic basin whose shallow lake is so still and mineral-clear that the bottom is charted by eye.',
			'Salt harvesters work the evaporite flats on its western margin.',
		],
	},
	{
		name: 'Spire of Undal', lat: 61.0, lon: -112.0, type: 'Monument',
		summary: [
			'A single black column, eight hundred metres tall, standing on an otherwise level tundra. No tool marks. No foundation.',
			'Orbital imaging shows it casts no thermal shadow.',
		],
	},
	{
		name: 'Marrow Delta', lat: -18.5, lon: 8.0, type: 'River delta',
		summary: [
			'Seven distributaries fan into the southern sea, depositing red silt that stains the water for two hundred kilometres offshore.',
			'Rice terraces climb the older delta lobes.',
		],
	},
	{
		name: 'Hollowcrown Massif', lat: 30.5, lon: 88.0, type: 'Mountain range',
		summary: [
			'The highest ground on the planet, its summit ring enclosing a frozen cirque known as the Crown.',
			'Passes are open for eleven weeks of the year.',
		],
	},
	{
		name: 'Sable Archipelago', lat: -2.0, lon: -150.0, type: 'Islands',
		summary: [
			'Three hundred volcanic islands of black sand and dense forest, strung along a hotspot track.',
			'Each island keeps its own calendar.',
		],
	},
	{
		name: 'Ironvein Canyon', lat: 22.0, lon: -88.0, type: 'Canyon',
		summary: [
			'A canyon system cut through banded iron formations, its walls striped red and black.',
			'The mining town of Sunder sits at the confluence of its two arms.',
		],
	},
	{
		name: 'Thessaly Station', lat: 74.0, lon: 40.0, type: 'Research station',
		summary: [
			'A polar observatory staffed year-round, tracking the satellites Octra and Pell from above the auroral belt.',
			'Its archive holds the longest continuous orbital record on the planet.',
		],
	},
	{
		name: 'Duskwater Trench', lat: -48.0, lon: 150.0, type: 'Ocean trench',
		summary: [
			'The deepest point in the southern ocean, where the sea floor drops past eleven thousand metres.',
			'Sonar returns from its floor are inconsistent between passes.',
		],
	},
	{
		name: 'Amberfall', lat: -56.0, lon: -20.0, type: 'Waterfall',
		summary: [
			'A glacial meltwater fall dropping off the southern ice shelf, tinted amber by suspended sediment.',
			'Visible from orbit in late summer.',
		],
	},
	{
		name: 'Old Meridian Observatory', lat: 0.0, lon: 0.0, type: 'Observatory',
		summary: [
			'The origin point of the planetary grid. A ruined transit telescope marks the prime meridian where it crosses the equator.',
			'All coordinates are measured from this stone.',
		],
	},
];
