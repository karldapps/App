<?php
/**
 * Front-end AJAX endpoint: receives the visitor's question, applies rate
 * limiting, forwards to the API client, returns the answer as JSON.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class CAB_Ajax {

	public function __construct() {
		add_action( 'wp_ajax_cab_ask', array( $this, 'handle_ask' ) );
		add_action( 'wp_ajax_nopriv_cab_ask', array( $this, 'handle_ask' ) );
	}

	public function handle_ask() {
		check_ajax_referer( 'cab_ask', 'nonce' );

		if ( ! $this->check_rate_limit() ) {
			wp_send_json_error(
				array( 'message' => __( 'You are asking questions too quickly. Please wait a moment and try again.', 'claude-askbox' ) ),
				429
			);
		}

		$question = isset( $_POST['question'] ) ? sanitize_textarea_field( wp_unslash( $_POST['question'] ) ) : '';
		$question = trim( $question );

		if ( '' === $question ) {
			wp_send_json_error( array( 'message' => __( 'Please type a question first.', 'claude-askbox' ) ), 400 );
		}
		if ( mb_strlen( $question ) > 2000 ) {
			wp_send_json_error( array( 'message' => __( 'That question is too long — please keep it under 2000 characters.', 'claude-askbox' ) ), 400 );
		}

		$history = $this->sanitize_history();

		$result = CAB_Api::ask( $question, $history );

		if ( is_wp_error( $result ) ) {
			wp_send_json_error( array( 'message' => $result->get_error_message() ), 500 );
		}

		wp_send_json_success( array( 'answer' => $result['answer'] ) );
	}

	/**
	 * Validate the client-supplied conversation history. Only well-formed,
	 * strictly alternating user/assistant turns are accepted, capped by the
	 * configured memory setting.
	 */
	private function sanitize_history() {
		$max_turns = (int) cab_get_option( 'history_turns' );
		if ( $max_turns < 1 || empty( $_POST['history'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Missing -- verified in handle_ask()
			return array();
		}

		$raw = json_decode( (string) wp_unslash( $_POST['history'] ), true ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- JSON payload; each item sanitized below
		if ( ! is_array( $raw ) ) {
			return array();
		}

		// Keep only the most recent N pairs (2 messages per pair).
		$raw = array_slice( $raw, -2 * $max_turns );

		$history  = array();
		$expected = 'user';
		foreach ( $raw as $item ) {
			if ( ! is_array( $item ) || ! isset( $item['role'], $item['content'] ) ) {
				return array();
			}
			$role = 'assistant' === $item['role'] ? 'assistant' : 'user';
			if ( $role !== $expected ) {
				// History must start with 'user' and alternate; discard otherwise.
				return array();
			}
			$content = trim( sanitize_textarea_field( (string) $item['content'] ) );
			if ( '' === $content || mb_strlen( $content ) > 6000 ) {
				return array();
			}
			$history[] = array(
				'role'    => $role,
				'content' => $content,
			);
			$expected = 'user' === $expected ? 'assistant' : 'user';
		}

		// The last history entry must be an assistant answer so that the new
		// question forms a valid alternating sequence.
		if ( $history && 'assistant' !== end( $history )['role'] ) {
			array_pop( $history );
		}

		return $history;
	}

	/**
	 * Simple per-IP rate limit using transients.
	 */
	private function check_rate_limit() {
		$limit  = (int) cab_get_option( 'rate_limit_count' );
		$window = (int) cab_get_option( 'rate_limit_window' );

		$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : 'unknown';
		$key = 'cab_rl_' . md5( $ip . wp_salt( 'nonce' ) );

		$count = (int) get_transient( $key );
		if ( $count >= $limit ) {
			return false;
		}

		// Note: the window is approximate — the TTL refreshes on each request.
		set_transient( $key, $count + 1, $window );
		return true;
	}
}
