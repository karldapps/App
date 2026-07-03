<?php
/**
 * [claude_askbox] shortcode — renders the front-end ask box and enqueues
 * assets only on pages that use it.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class CAB_Shortcode {

	public function __construct() {
		add_action( 'init', array( $this, 'register_shortcode' ) );
		add_action( 'wp_enqueue_scripts', array( $this, 'register_assets' ) );
	}

	public function register_shortcode() {
		add_shortcode( 'claude_askbox', array( $this, 'render' ) );
	}

	public function register_assets() {
		wp_register_style(
			'cab-askbox',
			CAB_PLUGIN_URL . 'assets/css/askbox.css',
			array(),
			CAB_VERSION
		);
		wp_register_script(
			'cab-askbox',
			CAB_PLUGIN_URL . 'assets/js/askbox.js',
			array(),
			CAB_VERSION,
			true
		);
	}

	/**
	 * Shortcode attributes:
	 *   title        heading above the box ("" hides it)
	 *   placeholder  input placeholder text
	 *   button       submit button label
	 */
	public function render( $atts ) {
		$atts = shortcode_atts( array(
			'title'       => __( 'Ask us anything', 'claude-askbox' ),
			'placeholder' => __( 'Type your question…', 'claude-askbox' ),
			'button'      => __( 'Ask', 'claude-askbox' ),
		), $atts, 'claude_askbox' );

		wp_enqueue_style( 'cab-askbox' );
		wp_enqueue_script( 'cab-askbox' );
		wp_localize_script( 'cab-askbox', 'cabAskbox', array(
			'ajaxUrl'      => admin_url( 'admin-ajax.php' ),
			'nonce'        => wp_create_nonce( 'cab_ask' ),
			'historyTurns' => (int) cab_get_option( 'history_turns' ),
			'i18n'         => array(
				'thinking' => __( 'Thinking…', 'claude-askbox' ),
				'error'    => __( 'Something went wrong. Please try again.', 'claude-askbox' ),
				'you'      => __( 'You', 'claude-askbox' ),
				'ai'       => __( 'AI', 'claude-askbox' ),
			),
		) );

		ob_start();
		?>
		<div class="cab-askbox" data-cab-askbox>
			<?php if ( '' !== $atts['title'] ) : ?>
				<h3 class="cab-askbox__title"><?php echo esc_html( $atts['title'] ); ?></h3>
			<?php endif; ?>

			<div class="cab-askbox__messages" data-cab-messages aria-live="polite"></div>

			<form class="cab-askbox__form" data-cab-form>
				<textarea
					class="cab-askbox__input"
					data-cab-input
					aria-label="<?php esc_attr_e( 'Your question', 'claude-askbox' ); ?>"
					rows="2"
					maxlength="2000"
					placeholder="<?php echo esc_attr( $atts['placeholder'] ); ?>"
					required></textarea>
				<button type="submit" class="cab-askbox__button" data-cab-submit>
					<?php echo esc_html( $atts['button'] ); ?>
				</button>
			</form>
			<p class="cab-askbox__status" data-cab-status role="status"></p>
		</div>
		<?php
		return ob_get_clean();
	}
}
