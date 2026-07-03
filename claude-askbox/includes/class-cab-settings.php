<?php
/**
 * Admin settings: API mode (own key vs managed subscription), model, limits.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class CAB_Settings {

	public function __construct() {
		add_action( 'admin_menu', array( $this, 'add_menu' ) );
		add_action( 'admin_init', array( $this, 'register_settings' ) );
		add_action( 'admin_post_cab_validate_license', array( $this, 'handle_validate_license' ) );
	}

	public function add_menu() {
		add_menu_page(
			__( 'Claude Ask Box', 'claude-askbox' ),
			__( 'Claude Ask Box', 'claude-askbox' ),
			'manage_options',
			'claude-askbox',
			array( $this, 'render_page' ),
			'dashicons-format-chat',
			58
		);
		add_submenu_page(
			'claude-askbox',
			__( 'Settings', 'claude-askbox' ),
			__( 'Settings', 'claude-askbox' ),
			'manage_options',
			'claude-askbox',
			array( $this, 'render_page' )
		);
	}

	public function register_settings() {
		register_setting( 'cab_options_group', 'cab_options', array(
			'type'              => 'array',
			'sanitize_callback' => array( $this, 'sanitize_options' ),
		) );
	}

	/**
	 * Sanitize and validate all option fields.
	 */
	public function sanitize_options( $input ) {
		$existing = wp_parse_args( (array) get_option( 'cab_options', array() ), cab_default_options() );
		$out      = $existing;

		if ( isset( $input['api_mode'] ) ) {
			$out['api_mode'] = in_array( $input['api_mode'], array( 'own_key', 'managed' ), true )
				? $input['api_mode']
				: 'own_key';
		}

		if ( isset( $input['api_key'] ) ) {
			$key = trim( sanitize_text_field( $input['api_key'] ) );
			// Blank submission keeps the stored key (the field is rendered empty for security).
			if ( '' !== $key ) {
				$out['api_key'] = $key;
			}
		}
		if ( ! empty( $input['clear_api_key'] ) ) {
			$out['api_key'] = '';
		}

		if ( isset( $input['model'] ) ) {
			$out['model'] = sanitize_text_field( $input['model'] );
		}

		if ( isset( $input['max_tokens'] ) ) {
			$out['max_tokens'] = min( 8192, max( 128, absint( $input['max_tokens'] ) ) );
		}

		if ( isset( $input['managed_relay_url'] ) ) {
			$out['managed_relay_url'] = esc_url_raw( untrailingslashit( trim( $input['managed_relay_url'] ) ) );
		}

		if ( isset( $input['license_key'] ) ) {
			$new_license = trim( sanitize_text_field( $input['license_key'] ) );
			if ( $new_license !== $existing['license_key'] ) {
				// Force re-validation when the license changes.
				delete_transient( 'cab_license_status' );
			}
			$out['license_key'] = $new_license;
		}

		if ( isset( $input['about_service'] ) ) {
			$out['about_service'] = sanitize_textarea_field( $input['about_service'] );
		}

		if ( isset( $input['custom_instructions'] ) ) {
			$out['custom_instructions'] = sanitize_textarea_field( $input['custom_instructions'] );
		}

		if ( isset( $input['rate_limit_count'] ) ) {
			$out['rate_limit_count'] = max( 1, absint( $input['rate_limit_count'] ) );
		}

		if ( isset( $input['rate_limit_window'] ) ) {
			$out['rate_limit_window'] = max( 30, absint( $input['rate_limit_window'] ) );
		}

		if ( isset( $input['history_turns'] ) ) {
			$out['history_turns'] = min( 20, absint( $input['history_turns'] ) );
		}

		return $out;
	}

	/**
	 * "Validate license" button handler.
	 */
	public function handle_validate_license() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Insufficient permissions.', 'claude-askbox' ) );
		}
		check_admin_referer( 'cab_validate_license' );

		delete_transient( 'cab_license_status' );
		$status = CAB_License::get_status( true );

		wp_safe_redirect( add_query_arg(
			array(
				'page'        => 'claude-askbox',
				'cab_license' => $status['valid'] ? 'valid' : 'invalid',
			),
			admin_url( 'admin.php' )
		) );
		exit;
	}

	public function render_page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}

		$o = wp_parse_args( (array) get_option( 'cab_options', array() ), cab_default_options() );

		if ( isset( $_GET['cab_license'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			$is_valid = 'valid' === sanitize_key( wp_unslash( $_GET['cab_license'] ) ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			printf(
				'<div class="notice notice-%s is-dismissible"><p>%s</p></div>',
				$is_valid ? 'success' : 'error',
				$is_valid
					? esc_html__( 'License is valid — managed mode is ready to use.', 'claude-askbox' )
					: esc_html__( 'License could not be validated. Check the key and the service URL.', 'claude-askbox' )
			);
		}
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Claude Ask Box — Settings', 'claude-askbox' ); ?></h1>

			<p><?php esc_html_e( 'Add the ask box to any page or post with the shortcode:', 'claude-askbox' ); ?>
				<code>[claude_askbox]</code></p>

			<form method="post" action="options.php">
				<?php settings_fields( 'cab_options_group' ); ?>

				<h2><?php esc_html_e( 'API Connection', 'claude-askbox' ); ?></h2>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><?php esc_html_e( 'How do you want to connect?', 'claude-askbox' ); ?></th>
						<td>
							<fieldset>
								<label>
									<input type="radio" name="cab_options[api_mode]" value="own_key" <?php checked( $o['api_mode'], 'own_key' ); ?> />
									<strong><?php esc_html_e( 'My own Anthropic API key', 'claude-askbox' ); ?></strong>
									— <?php esc_html_e( 'you pay Anthropic directly for usage.', 'claude-askbox' ); ?>
								</label><br />
								<label>
									<input type="radio" name="cab_options[api_mode]" value="managed" <?php checked( $o['api_mode'], 'managed' ); ?> />
									<strong><?php esc_html_e( 'Managed plan (monthly subscription)', 'claude-askbox' ); ?></strong>
									— <?php esc_html_e( 'no API key needed; requests are billed to your subscription.', 'claude-askbox' ); ?>
								</label>
							</fieldset>
						</td>
					</tr>

					<tr>
						<th scope="row"><label for="cab_api_key"><?php esc_html_e( 'Anthropic API key', 'claude-askbox' ); ?></label></th>
						<td>
							<input type="password" id="cab_api_key" name="cab_options[api_key]" value="" class="regular-text" autocomplete="off"
								placeholder="<?php echo $o['api_key'] ? esc_attr__( 'Key saved — enter a new key to replace it', 'claude-askbox' ) : 'sk-ant-...'; ?>" />
							<?php if ( $o['api_key'] ) : ?>
								<label style="margin-left:8px;">
									<input type="checkbox" name="cab_options[clear_api_key]" value="1" />
									<?php esc_html_e( 'Remove saved key', 'claude-askbox' ); ?>
								</label>
							<?php endif; ?>
							<p class="description"><?php esc_html_e( 'Used only in "own key" mode. Get one at console.anthropic.com.', 'claude-askbox' ); ?></p>
						</td>
					</tr>

					<tr>
						<th scope="row"><label for="cab_license_key"><?php esc_html_e( 'Subscription license key', 'claude-askbox' ); ?></label></th>
						<td>
							<input type="text" id="cab_license_key" name="cab_options[license_key]" value="<?php echo esc_attr( $o['license_key'] ); ?>" class="regular-text" autocomplete="off" />
							<p class="description"><?php esc_html_e( 'Used only in "managed plan" mode. You receive this key when you subscribe.', 'claude-askbox' ); ?></p>
							<?php
							$status = CAB_License::get_status();
							if ( 'managed' === $o['api_mode'] && $o['license_key'] ) {
								printf(
									'<p><strong>%s:</strong> %s</p>',
									esc_html__( 'License status', 'claude-askbox' ),
									$status['valid']
										? '<span style="color:green;">' . esc_html__( 'Active', 'claude-askbox' ) . ( ! empty( $status['plan'] ) ? ' (' . esc_html( $status['plan'] ) . ')' : '' ) . '</span>'
										: '<span style="color:#b32d2e;">' . esc_html__( 'Not validated', 'claude-askbox' ) . '</span>'
								);
							}
							?>
						</td>
					</tr>

					<tr>
						<th scope="row"><label for="cab_relay_url"><?php esc_html_e( 'Managed service URL', 'claude-askbox' ); ?></label></th>
						<td>
							<input type="url" id="cab_relay_url" name="cab_options[managed_relay_url]" value="<?php echo esc_attr( $o['managed_relay_url'] ); ?>" class="regular-text code" />
							<p class="description"><?php esc_html_e( 'Endpoint of the managed relay service. Normally you never need to change this.', 'claude-askbox' ); ?></p>
						</td>
					</tr>
				</table>

				<h2><?php esc_html_e( 'Model & Limits', 'claude-askbox' ); ?></h2>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><label for="cab_model"><?php esc_html_e( 'Claude model', 'claude-askbox' ); ?></label></th>
						<td>
							<select id="cab_model" name="cab_options[model]">
								<?php
								$models = array(
									'claude-opus-4-8'  => 'Claude Opus 4.8 (best quality)',
									'claude-sonnet-5'  => 'Claude Sonnet 5 (balanced)',
									'claude-haiku-4-5' => 'Claude Haiku 4.5 (fastest, cheapest)',
								);
								foreach ( $models as $id => $label ) {
									printf( '<option value="%s" %s>%s</option>', esc_attr( $id ), selected( $o['model'], $id, false ), esc_html( $label ) );
								}
								?>
							</select>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="cab_max_tokens"><?php esc_html_e( 'Max answer length (tokens)', 'claude-askbox' ); ?></label></th>
						<td>
							<input type="number" id="cab_max_tokens" name="cab_options[max_tokens]" value="<?php echo esc_attr( $o['max_tokens'] ); ?>" min="128" max="8192" step="1" />
							<p class="description"><?php esc_html_e( 'Caps answer length and per-question cost. 1024 is a good default for an ask box.', 'claude-askbox' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="cab_rate_count"><?php esc_html_e( 'Rate limit', 'claude-askbox' ); ?></label></th>
						<td>
							<input type="number" id="cab_rate_count" name="cab_options[rate_limit_count]" value="<?php echo esc_attr( $o['rate_limit_count'] ); ?>" min="1" style="width:70px;" />
							<?php esc_html_e( 'questions per', 'claude-askbox' ); ?>
							<input type="number" name="cab_options[rate_limit_window]" value="<?php echo esc_attr( $o['rate_limit_window'] ); ?>" min="30" style="width:80px;" />
							<?php esc_html_e( 'seconds, per visitor.', 'claude-askbox' ); ?>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="cab_history"><?php esc_html_e( 'Conversation memory', 'claude-askbox' ); ?></label></th>
						<td>
							<input type="number" id="cab_history" name="cab_options[history_turns]" value="<?php echo esc_attr( $o['history_turns'] ); ?>" min="0" max="20" style="width:70px;" />
							<p class="description"><?php esc_html_e( 'How many previous question/answer pairs are sent as context for follow-up questions. 0 disables follow-ups.', 'claude-askbox' ); ?></p>
						</td>
					</tr>
				</table>

				<?php submit_button(); ?>
			</form>

			<?php if ( 'managed' === $o['api_mode'] && $o['license_key'] ) : ?>
				<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
					<input type="hidden" name="action" value="cab_validate_license" />
					<?php wp_nonce_field( 'cab_validate_license' ); ?>
					<?php submit_button( __( 'Validate license now', 'claude-askbox' ), 'secondary' ); ?>
				</form>
			<?php endif; ?>
		</div>
		<?php
	}
}
