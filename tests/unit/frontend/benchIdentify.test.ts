import { expect, test } from '@playwright/test';
import type { DeviceReport } from '../../../services/frontend-service/src/scripts/embedding/benchDevice';
import { identify } from '../../../services/frontend-service/src/scripts/embedding/benchIdentify';

type Overrides = Partial<Omit<DeviceReport, 'screen'>> & {
	screen?: Partial<DeviceReport['screen']>;
};

const device = (overrides: Overrides) =>
	({
		userAgent: '',
		platform: '',
		maxTouchPoints: 0,
		userAgentData: null,
		webgl: null,
		...overrides,
		screen: { width: 0, height: 0, pixelRatio: 1, ...overrides.screen },
	}) as DeviceReport;

test.describe('identify', () => {
	test('an iPhone is not named, only narrowed by its screen', () => {
		const result = identify(
			device({
				userAgent:
					'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
				platform: 'iPhone',
				screen: { width: 393, height: 852, pixelRatio: 3 },
			}),
		);

		expect(result.model).toBeNull();
		expect(result.modelCandidates).toContain('iPhone 15 Pro');
		expect(result.os).toBe('iOS 18.6');
		expect(result.osNote).toBe('ios-version-frozen');
		expect(result.browser).toBe('Safari 18.6');
		expect(result.engine).toBe('WebKit');
	});

	test('an iPad that sends a Mac user agent is told apart by touch', () => {
		const result = identify(
			device({
				userAgent:
					'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15',
				platform: 'MacIntel',
				maxTouchPoints: 5,
				screen: { width: 820, height: 1180, pixelRatio: 2 },
			}),
		);

		expect(result.os).toBe('iPadOS');
		expect(result.modelCandidates).toContain('iPad (10th gen)');
		expect(result.model).toBeNull();
	});

	test('a Mac without touch is not an iPad and its chip comes from the GPU name', () => {
		const result = identify(
			device({
				userAgent:
					'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/150.0.0.0 Safari/537.36',
				platform: 'MacIntel',
				webgl: {
					vendor: '',
					renderer: 'ANGLE (Apple, Apple M2, OpenGL 4.1)',
					maskedVendor: '',
					maskedRenderer: '',
				},
			}),
		);

		expect(result.model).toBe('Mac with Apple M2');
		expect(result.engine).toBeNull();
	});

	test('Android names its model', () => {
		const result = identify(
			device({
				userAgent:
					'Mozilla/5.0 (Linux; Android 16; RMX3770) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36',
			}),
		);

		expect(result.model).toBe('RMX3770');
		expect(result.os).toBe('Android 16');
		expect(result.browser).toBe('Chrome 156.0.0.0');
	});

	test('a plain desktop browser leaves the model unknown', () => {
		const result = identify(
			device({
				userAgent:
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/156.0.0.0 Safari/537.36',
			}),
		);

		expect(result.model).toBeNull();
		expect(result.modelCandidates).toEqual([]);
	});
});
