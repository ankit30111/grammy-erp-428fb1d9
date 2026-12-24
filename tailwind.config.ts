
import type { Config } from "tailwindcss";

export default {
	darkMode: ["class"],
	content: [
		"./pages/**/*.{ts,tsx}",
		"./components/**/*.{ts,tsx}",
		"./app/**/*.{ts,tsx}",
		"./src/**/*.{ts,tsx}",
	],
	prefix: "",
	theme: {
		container: {
			center: true,
			padding: '2rem',
			screens: {
				'2xl': '1400px'
			}
		},
		extend: {
			fontFamily: {
				sans: ['"Figtree Variable"', 'Century Gothic', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
				mono: ['"JetBrains Mono Variable"', '"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
			},
			colors: {
				border: 'hsl(var(--border))',
				input: 'hsl(var(--input))',
				ring: 'hsl(var(--ring))',
				hairline: 'hsl(var(--hairline))',
				'surface-2': 'hsl(var(--surface-2))',
				sunken: 'hsl(var(--sunken))',
				background: 'hsl(var(--background))',
				foreground: 'hsl(var(--foreground))',
				primary: {
					DEFAULT: 'hsl(var(--primary))',
					foreground: 'hsl(var(--primary-foreground))'
				},
				secondary: {
					DEFAULT: 'hsl(var(--secondary))',
					foreground: 'hsl(var(--secondary-foreground))'
				},
				destructive: {
					DEFAULT: 'hsl(var(--destructive))',
					foreground: 'hsl(var(--destructive-foreground))',
					wash: 'hsl(var(--destructive-wash))'
				},
				success: {
					DEFAULT: 'hsl(var(--success))',
					wash: 'hsl(var(--success-wash))'
				},
				ccl: {
					DEFAULT: 'hsl(var(--ccl))',
					foreground: 'hsl(var(--ccl-foreground))',
					wash: 'hsl(var(--ccl-wash))'
				},
				warning: {
					DEFAULT: 'hsl(var(--warning))',
					wash: 'hsl(var(--warning-wash))'
				},
				muted: {
					DEFAULT: 'hsl(var(--muted))',
					foreground: 'hsl(var(--muted-foreground))'
				},
				accent: {
					DEFAULT: 'hsl(var(--accent))',
					foreground: 'hsl(var(--accent-foreground))'
				},
				popover: {
					DEFAULT: 'hsl(var(--popover))',
					foreground: 'hsl(var(--popover-foreground))'
				},
				card: {
					DEFAULT: 'hsl(var(--card))',
					foreground: 'hsl(var(--card-foreground))'
				},
                // ERP app specific colors
                status: {
                    approved: 'hsl(var(--success))',
                    pending: 'hsl(var(--warning))',
                    rejected: 'hsl(var(--destructive))',
                    inProgress: 'hsl(var(--primary))'
                },
                department: {
                    production: 'hsl(var(--foreground))',
                    quality: 'hsl(var(--foreground))',
                    store: 'hsl(var(--foreground))',
                    dispatch: 'hsl(var(--foreground))',
                    purchase: 'hsl(var(--foreground))'
                },
				sidebar: {
					DEFAULT: 'hsl(var(--sidebar-background))',
					foreground: 'hsl(var(--sidebar-foreground))',
					primary: 'hsl(var(--sidebar-primary))',
					'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
					accent: 'hsl(var(--sidebar-accent))',
					'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
					border: 'hsl(var(--sidebar-border))',
					ring: 'hsl(var(--sidebar-ring))'
				}
			},
			borderRadius: {
				xl: 'calc(var(--radius) + 4px)',
				lg: 'var(--radius)',
				md: 'calc(var(--radius) - 3px)',
				sm: 'calc(var(--radius) - 5px)'
			},
			boxShadow: {
				xs: '0 1px 2px hsl(var(--shadow) / calc(0.06 * var(--shadow-k)))',
				sm: '0 1px 2px hsl(var(--shadow) / calc(0.05 * var(--shadow-k))), 0 6px 18px -14px hsl(var(--shadow) / calc(0.22 * var(--shadow-k)))',
				DEFAULT: '0 1px 2px hsl(var(--shadow) / calc(0.05 * var(--shadow-k))), 0 6px 18px -14px hsl(var(--shadow) / calc(0.22 * var(--shadow-k)))',
				md: '0 2px 6px -1px hsl(var(--shadow) / calc(0.07 * var(--shadow-k))), 0 14px 30px -14px hsl(var(--shadow) / calc(0.28 * var(--shadow-k)))',
				lg: '0 4px 12px -2px hsl(var(--shadow) / calc(0.08 * var(--shadow-k))), 0 28px 60px -24px hsl(var(--shadow) / calc(0.4 * var(--shadow-k)))'
			},
			transitionTimingFunction: {
				settle: 'cubic-bezier(.16, 1, .3, 1)'
			},
			keyframes: {
				'accordion-down': {
					from: {
						height: '0'
					},
					to: {
						height: 'var(--radix-accordion-content-height)'
					}
				},
				'accordion-up': {
					from: {
						height: 'var(--radix-accordion-content-height)'
					},
					to: {
						height: '0'
					}
				},
                'pulse-slow': {
                    '0%, 100%': { opacity: '1' },
                    '50%': { opacity: '0.5' },
                }
			},
			animation: {
				'accordion-down': 'accordion-down 0.2s ease-out',
				'accordion-up': 'accordion-up 0.2s ease-out',
                'pulse-slow': 'pulse-slow 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
			}
		}
	},
	plugins: [require("tailwindcss-animate")],
} satisfies Config;
