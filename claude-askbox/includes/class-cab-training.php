<?php
/**
 * AI Training: an "About your service" description plus a Knowledge Base
 * custom post type. Everything here is compiled into the system prompt so
 * the AI learns about this specific site's service.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class CAB_Training {

	const CPT = 'cab_knowledge';

	public function __construct() {
		add_action( 'init', array( __CLASS__, 'register_post_type' ) );
		add_action( 'admin_menu', array( $this, 'add_menu' ) );
	}

	public static function register_post_type() {
		register_post_type( self::CPT, array(
			'labels' => array(
				'name'          => __( 'AI Knowledge', 'claude-askbox' ),
				'singular_name' => __( 'Knowledge Entry', 'claude-askbox' ),
				'add_new_item'  => __( 'Add Knowledge Entry', 'claude-askbox' ),
				'edit_item'     => __( 'Edit Knowledge Entry', 'claude-askbox' ),
				'menu_name'     => __( 'AI Training', 'claude-askbox' ),
			),
			'public'              => false,
			'show_ui'             => true,
			'show_in_menu'        => 'claude-askbox',
			'exclude_from_search' => true,
			'show_in_rest'        => true, // enables the block editor
			'supports'            => array( 'title', 'editor' ),
			'capability_type'     => 'post',
			'map_meta_cap'        => true,
		) );
	}

	public function add_menu() {
		add_submenu_page(
			'claude-askbox',
			__( 'Training Guide', 'claude-askbox' ),
			__( 'Training Guide', 'claude-askbox' ),
			'manage_options',
			'claude-askbox-training',
			array( $this, 'render_guide' )
		);
	}

	public function render_guide() {
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Training your AI', 'claude-askbox' ); ?></h1>
			<p><?php esc_html_e( 'The ask box answers using three sources, all specific to this site:', 'claude-askbox' ); ?></p>
			<ol>
				<li>
					<strong><?php esc_html_e( 'About your service', 'claude-askbox' ); ?></strong> —
					<?php esc_html_e( 'a short description of what you do, set on the Settings page (or below). This anchors every answer.', 'claude-askbox' ); ?>
				</li>
				<li>
					<strong><?php esc_html_e( 'AI Knowledge entries', 'claude-askbox' ); ?></strong> —
					<?php
					printf(
						/* translators: %s: link to knowledge entries list */
						esc_html__( 'documents in %s. Add pricing, FAQs, policies, opening hours, product details — anything visitors might ask about. Each published entry is included in the AI\'s context.', 'claude-askbox' ),
						'<a href="' . esc_url( admin_url( 'edit.php?post_type=' . self::CPT ) ) . '">' . esc_html__( 'AI Knowledge', 'claude-askbox' ) . '</a>'
					);
					?>
				</li>
				<li>
					<strong><?php esc_html_e( 'Skills', 'claude-askbox' ); ?></strong> —
					<?php
					printf(
						/* translators: %s: link to skills page */
						esc_html__( 'reusable instruction blocks on the %s page that shape how the AI behaves on this site (e.g. "Always suggest booking a consultation", "Answer in a friendly tone", "Never quote prices without the disclaimer").', 'claude-askbox' ),
						'<a href="' . esc_url( admin_url( 'admin.php?page=claude-askbox-skills' ) ) . '">' . esc_html__( 'Skills', 'claude-askbox' ) . '</a>'
					);
					?>
				</li>
			</ol>

			<h2><?php esc_html_e( 'About your service', 'claude-askbox' ); ?></h2>
			<form method="post" action="options.php">
				<?php settings_fields( 'cab_options_group' ); ?>
				<?php $o = wp_parse_args( (array) get_option( 'cab_options', array() ), cab_default_options() ); ?>
				<textarea name="cab_options[about_service]" rows="8" class="large-text" placeholder="<?php esc_attr_e( 'e.g. We are a family-run plumbing company in Leeds. We handle emergency callouts 24/7, bathroom installations and boiler servicing. We cover a 20-mile radius...', 'claude-askbox' ); ?>"><?php echo esc_textarea( $o['about_service'] ); ?></textarea>

				<h2><?php esc_html_e( 'Extra instructions (optional)', 'claude-askbox' ); ?></h2>
				<textarea name="cab_options[custom_instructions]" rows="5" class="large-text" placeholder="<?php esc_attr_e( 'e.g. Keep answers under 100 words. If someone asks for a quote, direct them to the contact page.', 'claude-askbox' ); ?>"><?php echo esc_textarea( $o['custom_instructions'] ); ?></textarea>

				<?php submit_button( __( 'Save training', 'claude-askbox' ) ); ?>
			</form>
		</div>
		<?php
	}

	/**
	 * Build the knowledge portion of the system prompt from published entries.
	 */
	public static function get_knowledge_text() {
		$posts = get_posts( array(
			'post_type'      => self::CPT,
			'post_status'    => 'publish',
			'posts_per_page' => 50,
			'orderby'        => 'menu_order title',
			'order'          => 'ASC',
		) );

		if ( ! $posts ) {
			return '';
		}

		$sections = array();
		foreach ( $posts as $post ) {
			$content = wp_strip_all_tags( strip_shortcodes( $post->post_content ) );
			$content = trim( preg_replace( "/\n{3,}/", "\n\n", $content ) );
			if ( '' === $content ) {
				continue;
			}
			$sections[] = '### ' . $post->post_title . "\n" . $content;
		}

		return implode( "\n\n", $sections );
	}
}
