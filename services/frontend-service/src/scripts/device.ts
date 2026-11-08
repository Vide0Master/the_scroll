type DeviceInfo = {
	hardwareConcurrency?: number;
	deviceMemory?: number;
	connection?: { saveData?: boolean };
};

/**
 * True on a weak device or a metered connection: the data-saver switch, at most 2 GB of memory
 * or at most 2 cores. The first two are Chromium-only; where a value is missing (Firefox, Safari)
 * the device counts as normal, because guessing "weak" would take the feature away for nothing.
 * Used to skip the eager model download and to ask the vector search for fewer candidates.
 */
export function isLowEndDevice(info: DeviceInfo = globalThis.navigator as DeviceInfo): boolean {
	return (
		info?.connection?.saveData === true ||
		(info?.deviceMemory !== undefined && info.deviceMemory <= 2) ||
		(info?.hardwareConcurrency !== undefined && info.hardwareConcurrency <= 2)
	);
}
