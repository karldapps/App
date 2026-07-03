<?php
/**
 * Subscription license validation for managed mode.
 *
 * The plugin author's relay service exposes POST {relay_url}/validate which
 * checks the license key + site URL against the billing system (e.g. Stripe
 * subscriptions). Results are cached for 12 hours so the relay is not hit on
 * every question. See docs/managed-service.md for the endpoint contract.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class CAB_License {

	const CACHE_KEY = 'cab_license_status';
	const CACHE_TTL = 12 * HOUR_IN_SECONDS;

	/**
	 * Get (cached) license status.
	 *
	 * @param bool $force Skip the cache and re-validate now.
	 * @return array { valid: bool, plan: string, expires: string }
	 */
	public static function get_status( $force = false ) {
		$default = array(
			'valid'   => false,
			'plan'    => '',
			'expires' => '',
		);

		$license = trim( (string) cab_get_option( 'license_key' ) );
		$relay   = cab_get_option( 'managed_relay_url' );
		if ( '' === $license || '' === $relay ) {
			return $default;
		}

		if ( ! $force ) {
			$cached = get_transient( self::CACHE_KEY );
			if ( is_array( $cached ) ) {
				return wp_parse_args( $cached, $default );
			}
		}

		$response = wp_remote_post( trailingslashit( $relay ) . 'validate', array(
			'timeout' => 20,
			'headers' => array( 'Content-Type' => 'application/json' ),
			'body'    => wp_json_encode( array(
				'license_key' => $license,
				'site_url'    => home_url(),
			) ),
		) );

		if ( is_wp_error( $response ) ) {
			// Network hiccup: keep whatever we knew for a short grace period
			// rather than knocking a paying customer's ask box offline.
			$status = wp_parse_args( (array) get_transient( self::CACHE_KEY ), $default );
			set_transient( self::CACHE_KEY, $status, 15 * MINUTE_IN_SECONDS );
			return $status;
		}

		$data   = json_decode( wp_remote_retrieve_body( $response ), true );
		$status = array(
			'valid'   => ! empty( $data['valid'] ),
			'plan'    => isset( $data['plan'] ) ? sanitize_text_field( $data['plan'] ) : '',
			'expires' => isset( $data['expires'] ) ? sanitize_text_field( $data['expires'] ) : '',
		);

		set_transient( self::CACHE_KEY, $status, self::CACHE_TTL );
		return $status;
	}
}
