import type { DeviceReport } from './benchDevice';

export interface Identified {
	/** The exact model when the browser names it; null when it does not. */
	model: string | null;
	/** Models that fit the screen when the browser hides the exact one (a hint, not a fact). */
	modelCandidates: string[];
	modelSource:
		'userAgentData.model' | 'android-user-agent' | 'screen-size' | 'webgl-renderer' | null;
	os: string | null;
	/** Why `os` is vague, when it is. */
	osNote:
		| 'ios-version-frozen'
		| 'ipados-version-hidden'
		| 'windows-10-or-11'
		| 'macos-version-hidden'
		| null;
	browser: string | null;
	/** Set on iOS and iPadOS, where every browser is Safari's WebKit underneath. */
	engine: 'WebKit' | null;
}

// CSS size (portrait) and pixel ratio of Apple screens. Several models share a screen, so a match
// narrows the guess to a list; it cannot name one model.
const IPHONES: [number, number, number, string[]][] = [
	[320, 568, 2, ['iPhone 5s', 'iPhone SE (1st gen)']],
	[375, 667, 2, ['iPhone 6/7/8', 'iPhone SE (2nd/3rd gen)']],
	[414, 736, 3, ['iPhone 6/7/8 Plus']],
	[375, 812, 3, ['iPhone X/XS/11 Pro', 'iPhone 12 mini/13 mini']],
	[360, 780, 3, ['iPhone 12 mini', 'iPhone 13 mini']],
	[414, 896, 2, ['iPhone XR', 'iPhone 11']],
	[414, 896, 3, ['iPhone XS Max', 'iPhone 11 Pro Max']],
	[390, 844, 3, ['iPhone 12', 'iPhone 12 Pro', 'iPhone 13', 'iPhone 13 Pro', 'iPhone 14']],
	[428, 926, 3, ['iPhone 12 Pro Max', 'iPhone 13 Pro Max', 'iPhone 14 Plus']],
	[393, 852, 3, ['iPhone 14 Pro', 'iPhone 15', 'iPhone 15 Pro', 'iPhone 16']],
	[430, 932, 3, ['iPhone 14 Pro Max', 'iPhone 15 Plus', 'iPhone 15 Pro Max', 'iPhone 16 Plus']],
	[402, 874, 3, ['iPhone 16 Pro', 'iPhone 17', 'iPhone 17 Pro']],
	[440, 956, 3, ['iPhone 16 Pro Max', 'iPhone 17 Pro Max']],
	[420, 912, 3, ['iPhone Air']],
];
const IPADS: [number, number, string[]][] = [
	[768, 1024, ['iPad 9.7"', 'iPad (5th-6th gen)', 'iPad mini (5th gen)']],
	[810, 1080, ['iPad 10.2" (7th-9th gen)']],
	[820, 1180, ['iPad (10th gen)', 'iPad Air (4th/5th gen)', 'iPad Air 11" (M2/M3)']],
	[744, 1133, ['iPad mini (6th/7th gen)']],
	[834, 1112, ['iPad Pro 10.5"', 'iPad Air (3rd gen)']],
	[834, 1194, ['iPad Pro 11" (1st-4th gen)']],
	[834, 1210, ['iPad Pro 11" (M4/M5)']],
	[1024, 1366, ['iPad Pro 12.9"', 'iPad Air 13" (M2/M3)']],
	[1032, 1376, ['iPad Pro 13" (M4/M5)']],
];

const first = (ua: string, pattern: RegExp) => pattern.exec(ua)?.[1] ?? null;
const dotted = (version: string | null) => version?.replaceAll('_', '.') ?? null;

/**
 * Best effort identification from what a page can read. Anything it cannot establish stays null or
 * an empty list, and the report says so: a guess is never presented as a fact.
 */
export function identify(device: DeviceReport): Identified {
	const { userAgent: ua, userAgentData: data, screen, platform, maxTouchPoints, webgl } = device;
	const isIphone = /iPhone/.test(ua);
	// iPadOS Safari sends a Mac user agent; only the touch screen gives it away.
	const isIpad = /iPad/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
	const portrait = [Math.min(screen.width, screen.height), Math.max(screen.width, screen.height)];
	let model: string | null = null;
	let modelSource: Identified['modelSource'] = null;
	let modelCandidates: string[] = [];

	const hintedModel = typeof data?.model === 'string' ? data.model : '';
	const androidModel = first(ua, /Android [\d.]+; ([^;)]+?)(?: Build|\))/);

	if (hintedModel) {
		model = hintedModel;
		modelSource = 'userAgentData.model';
	} else if (androidModel && !/^(K|Mobile)$/.test(androidModel)) {
		model = androidModel;
		modelSource = 'android-user-agent';
	} else if (isIphone) {
		modelCandidates =
			IPHONES.find(
				([w, h, ratio]) =>
					w === portrait[0] && h === portrait[1] && ratio === screen.pixelRatio,
			)?.[3] ?? [];
		modelSource = 'screen-size';
	} else if (isIpad) {
		modelCandidates = IPADS.find(([w, h]) => w === portrait[0] && h === portrait[1])?.[2] ?? [];
		modelSource = 'screen-size';
	} else {
		const chip = first(webgl?.renderer ?? '', /(Apple M\d\w*)/);
		if (chip) {
			model = `Mac with ${chip}`;
			modelSource = 'webgl-renderer';
		}
	}

	const platformVersion = typeof data?.platformVersion === 'string' ? data.platformVersion : null;
	let os: string | null = null;
	let osNote: Identified['osNote'] = null;

	if (isIphone) {
		os = `iOS ${dotted(first(ua, /OS (\d+[_\d]*)/))}`;
		osNote = 'ios-version-frozen';
	} else if (isIpad) {
		os = 'iPadOS';
		osNote = 'ipados-version-hidden';
	} else if (/Android/.test(ua)) {
		os = `Android ${first(ua, /Android ([\d.]+)/) ?? ''}`.trim();
	} else if (/Windows/.test(ua)) {
		if (data?.platform === 'Windows' && platformVersion) {
			os = `Windows ${parseInt(platformVersion, 10) >= 13 ? '11' : '10'}`;
		} else {
			os = 'Windows';
			osNote = 'windows-10-or-11';
		}
	} else if (/Macintosh/.test(ua)) {
		os = platformVersion ? `macOS ${platformVersion}` : 'macOS';
		osNote = platformVersion ? null : 'macos-version-hidden';
	} else if (/Linux/.test(ua)) {
		os = 'Linux';
	}

	const browser =
		[
			['Edge', /Edg\/([\d.]+)/],
			['Opera', /OPR\/([\d.]+)/],
			['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
			['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
			['Safari', /Version\/([\d.]+).*Safari/],
		]
			.map(([name, pattern]) => {
				const version = first(ua, pattern as RegExp);
				return version ? `${name} ${version}` : null;
			})
			.find(Boolean) ?? null;

	return {
		model,
		modelCandidates,
		modelSource,
		os,
		osNote,
		browser,
		engine: isIphone || isIpad ? 'WebKit' : null,
	};
}
